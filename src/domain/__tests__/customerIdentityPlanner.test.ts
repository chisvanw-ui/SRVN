import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildCustomerIdentityPlan } from '../../../scripts/plan-customer-identity';
import { buildWorkspaceStoredRecord, workspaceDocId } from '../workspaceAccess';

const actor = { uid: 'admin', name: 'Admin', role: 'super_admin' as const };
const customer = (id = 'one', ownerId = 'sales-a', taxCode = '0312345678', country = 'Vietnam') => ({
  docId: workspaceDocId('customer', id),
  ...buildWorkspaceStoredRecord('customer', id, JSON.stringify({ id, ownerId, taxCode, country, contacts: [{ name: 'Private Contact' }] }), actor),
  updatedAt: '2026-12-29T00:00:00Z',
});
const input = (records: unknown[] = [customer()], legacyCustomers: unknown[] = []) => ({ records, users: [{ uid: 'sales-a' }, { id: 'sales-b' }], legacyCustomers });
const temporaryDirectories: string[] = [];
afterEach(async () => { await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))); });

describe('offline customer identity review planner', () => {
  it('produces minimal claims without changing the supplied source or marking migration complete', () => {
    const source = input(); const before = JSON.stringify(source);
    const plan = buildCustomerIdentityPlan(source);
    expect(plan.proposedClaims).toEqual([{
      documentId: 'VN__0312345678',
      data: { schemaVersion: 1, key: 'VN__0312345678', countryCode: 'VN', normalizedTaxCode: '0312345678', customerId: 'one', ownerId: 'sales-a', revision: 1 },
      sourceDocumentId: 'customer__one', requiresServerTimestampAtApply: true,
    }]);
    expect(plan.quarantined).toEqual([]); expect(plan.duplicates).toEqual([]);
    expect(plan.readyForReview).toBe(true); expect(plan.canEnableReadinessMarker).toBe(false);
    expect(JSON.stringify(plan)).not.toContain('Private Contact');
    expect(JSON.stringify(source)).toBe(before);
  });

  it('quarantines collisions between different Sales, including formatting aliases, without picking an owner', () => {
    const plan = buildCustomerIdentityPlan(input([customer(), customer('two', 'sales-b', '0312.345.678', 'Việt Nam')]));
    expect(plan.duplicates).toEqual([{ key: 'VN__0312345678', records: [
      { source: 'workspace', docId: 'customer__one', customerId: 'one', ownerId: 'sales-a' },
      { source: 'workspace', docId: 'customer__two', customerId: 'two', ownerId: 'sales-b' },
    ] }]);
    expect(plan.proposedClaims).toEqual([]); expect(plan.readyForReview).toBe(false);
  });

  it('keeps country/branch identities distinct and excludes unidentified leads and tombstones', () => {
    const plan = buildCustomerIdentityPlan(input([
      customer(), customer('country', 'sales-b', '0312345678', 'SG'), customer('branch', 'sales-a', '0312345678-001'),
      customer('lead', 'sales-a', '', ''), { ...customer('deleted'), deleted: true },
    ]));
    expect(plan.proposedClaims.map((claim) => claim.documentId)).toEqual(['VN__0312345678', 'SG__0312345678', 'VN__0312345678001']);
    expect(plan.unidentified.map((item) => item.customerId)).toEqual(['lead']);
    expect(plan.tombstones.map((item) => item.customerId)).toEqual(['deleted']);
    expect(plan.duplicates).toEqual([]);
  });

  it('requires manual review of unresolved countries, missing owners, mismatched ownership and forged paths', () => {
    const forged = customer('forged'); forged.payload.ownerId = 'sales-b';
    const plan = buildCustomerIdentityPlan(input([
      customer('country', 'sales-a', '0312345678', 'Singapore'), customer('orphan', 'missing'), forged,
      { ...customer('path'), docId: 'customer__other' }, { ...customer('visibility'), visibility: 'COMPANY' },
    ]));
    expect(plan.quarantined).toHaveLength(5); expect(plan.proposedClaims).toEqual([]);
    expect(plan.readyForReview).toBe(false);
  });

  it('rejects repeated document IDs even when the two rows claim different identities', () => {
    const plan = buildCustomerIdentityPlan(input([customer(), customer('one', 'sales-a', '0987654321')]));
    expect(plan.proposedClaims).toEqual([]); expect(plan.quarantined[0].reason).toContain('Duplicate workspace');
  });

  it('requires an explicit legacy inventory and reports legacy collisions without auto-promoting records', () => {
    expect(() => buildCustomerIdentityPlan({ records: [], users: [] })).toThrow('legacyCustomers');
    const legacy = { docId: 'old', data: { ownerId: 'sales-b', taxCode: '0312 345678', country: 'VN' } };
    const plan = buildCustomerIdentityPlan(input([customer()], [legacy]));
    expect(plan.duplicates[0].records.map((record) => record.source)).toEqual(['workspace', 'legacy']);
    expect(plan.legacyInventory).toHaveLength(1); expect(plan.quarantined[0].reason).toContain('Legacy customer');
    expect(plan.proposedClaims).toEqual([]); expect(plan.canEnableReadinessMarker).toBe(false);
    expect(buildCustomerIdentityPlan(input([], [{ docId: 'old', data: { taxCode: '', country: '' } }])).readyForReview).toBe(false);
  });

  it('flags malformed inventory and ambiguous user IDs while ignoring known noncustomer workspace kinds', () => {
    const source = input([null, { kind: 'unknown' }, { kind: 'quotation' }]);
    source.users.push({ uid: 'sales-a' }, { uid: 'invalid/uid' });
    const plan = buildCustomerIdentityPlan(source);
    expect(plan.quarantined).toHaveLength(4); expect(plan.customerCount).toBe(0);
    expect(plan.readyForReview).toBe(false);
  });

  it('writes only a new local review file and refuses to overwrite either input or existing output', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'srvn-customer-plan-')); temporaryDirectories.push(directory);
    const sourcePath = join(directory, 'backup.json'); const outputPath = join(directory, 'review.json');
    const original = JSON.stringify(input()); await writeFile(sourcePath, original);
    const run = (...args: string[]) => spawnSync(process.execPath, [resolve('scripts/plan-customer-identity.ts'), ...args], { encoding: 'utf8' });
    const result = run('--input', sourcePath, '--output', outputPath);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(await readFile(outputPath, 'utf8'));
    expect(report.sourceSha256).toMatch(/^[a-f0-9]{64}$/); expect(report.canEnableReadinessMarker).toBe(false);
    expect(result.stdout).not.toContain('0312345678'); expect(result.stdout).not.toContain('Private Contact');
    expect(run('--input', sourcePath, '--output', sourcePath).status).toBe(1);
    expect(run('--input', sourcePath, '--output', outputPath).status).toBe(1);
    expect(await readFile(sourcePath, 'utf8')).toBe(original);
  });

  it('returns a review-needed exit status for collisions rather than treating an offline plan as rollout approval', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'srvn-customer-plan-')); temporaryDirectories.push(directory);
    const sourcePath = join(directory, 'backup.json');
    await writeFile(sourcePath, JSON.stringify(input([customer(), customer('two', 'sales-b')])));
    const result = spawnSync(process.execPath, [resolve('scripts/plan-customer-identity.ts'), '--input', sourcePath], { encoding: 'utf8' });
    expect(result.status, result.stderr).toBe(2);
    expect(JSON.parse(result.stdout)).toMatchObject({ readyForReview: false, canEnableReadinessMarker: false, duplicates: 1 });
  });
});
