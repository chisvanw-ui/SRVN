import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { normalizeCustomerTaxIdentity, type CustomerTaxIdentity } from '../src/domain/customerIdentity.ts';
import { isWorkspaceKind, MAX_WORKSPACE_PAYLOAD_BYTES, payloadByteLength, workspaceDocId } from '../src/domain/workspaceAccess.ts';

// Offline only: no Firebase SDK, credentials, HTTP client or database write path.
type ObjectValue = Record<string, unknown>;
interface Reference { source: 'workspace' | 'legacy'; docId: string; customerId: string; ownerId: string }
interface Candidate extends Reference { identity: CustomerTaxIdentity }
interface ReviewIssue extends Partial<Reference> { index?: number; reason: string }
const object = (value: unknown): value is ObjectValue => !!value && typeof value === 'object' && !Array.isArray(value);
const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);

export function buildCustomerIdentityPlan(input: unknown) {
  if (!object(input) || !Array.isArray(input.records) || !Array.isArray(input.users) || !Array.isArray(input.legacyCustomers)) {
    throw new Error('Input must explicitly include records[], users[] and legacyCustomers[]; use an empty legacy inventory only after checking it.');
  }
  const ownerIds = new Set<string>();
  const quarantined: ReviewIssue[] = [];
  for (const [index, value] of input.users.entries()) {
    if (!object(value)) { quarantined.push({ index, reason: 'Directory entry is not an object.' }); continue; }
    const uid = value.uid ?? value.id;
    if (!validId(uid) || (value.uid && value.id && value.uid !== value.id) || ownerIds.has(uid)) {
      quarantined.push({ index, reason: 'Directory entry has an invalid, ambiguous or repeated user ID.' }); continue;
    }
    ownerIds.add(uid);
  }
  const candidates: Candidate[] = [];
  const unidentified: Reference[] = [];
  const tombstones: Reference[] = [];
  const legacyInventory: Array<Reference & { identity: CustomerTaxIdentity | null }> = [];
  const seenDocuments = new Set<string>();
  const repeatedDocuments = new Set<string>();
  let customerCount = 0;
  for (const [index, value] of input.records.entries()) {
    if (!object(value)) { quarantined.push({ index, source: 'workspace', reason: 'Workspace export entry is not an object.' }); continue; }
    if (!isWorkspaceKind(value.kind)) { quarantined.push({ index, source: 'workspace', reason: 'Unknown workspace kind; confirm that no customer was omitted.' }); continue; }
    if (value.kind !== 'customer') continue;
    customerCount += 1;
    const reference: Reference = {
      source: 'workspace', docId: typeof value.docId === 'string' ? value.docId : '',
      customerId: typeof value.entityId === 'string' ? value.entityId : '', ownerId: typeof value.ownerId === 'string' ? value.ownerId : '',
    };
    try {
      if (seenDocuments.has(reference.docId)) { repeatedDocuments.add(reference.docId); throw new Error('Duplicate workspace document ID in the export.'); }
      seenDocuments.add(reference.docId);
      if (value.schemaVersion !== 2 || !validId(value.docId) || !validId(value.entityId) || !object(value.payload) ||
        !Number.isInteger(value.revision) || Number(value.revision) < 1 || typeof value.deleted !== 'boolean') {
        throw new Error('Customer must be a revisioned workspace v2 record.');
      }
      if (value.docId !== workspaceDocId('customer', value.entityId) || value.payload.id !== value.entityId) {
        throw new Error('Customer path/ID is not canonical; review without renaming the original record.');
      }
      if (!validId(value.ownerId) || value.payload.ownerId !== value.ownerId || !ownerIds.has(value.ownerId)) {
        throw new Error('Customer owner is missing, inconsistent or absent from the supplied directory.');
      }
      if (value.visibility !== 'COMMERCIAL' || value.financeOnly !== false || value.departmentId !== '' || value.channelId !== '' ||
        !Array.isArray(value.readerIds) || value.readerIds.length !== 0 || !validId(value.updatedBy) ||
        Object.keys(value.payload).length > 80 || payloadByteLength(JSON.stringify(value.payload)) > MAX_WORKSPACE_PAYLOAD_BYTES) {
        throw new Error('Customer envelope or payload is not a canonical v2 commercial record.');
      }
      if (value.deleted) { tombstones.push(reference); continue; }
      const taxCode = value.payload.taxCode === undefined ? '' : value.payload.taxCode;
      const country = value.payload.country === undefined ? '' : value.payload.country;
      if (typeof taxCode !== 'string' || typeof country !== 'string') throw new Error('Tax code and country must be text.');
      const identity = normalizeCustomerTaxIdentity(taxCode, country);
      if (identity) candidates.push({ ...reference, identity });
      else unidentified.push(reference);
    } catch (error) {
      quarantined.push({ ...reference, index, reason: error instanceof Error ? error.message : 'Invalid customer record.' });
    }
  }
  for (const [index, value] of input.legacyCustomers.entries()) {
    const reference: Reference = { source: 'legacy', docId: '', customerId: '', ownerId: '' };
    try {
      if (!object(value) || !validId(value.docId) || !object(value.data)) throw new Error('Legacy inventory entries need docId and data.');
      reference.docId = value.docId; reference.customerId = value.docId;
      reference.ownerId = typeof value.data.ownerId === 'string' ? value.data.ownerId : '';
      const taxCode = value.data.taxCode === undefined ? '' : value.data.taxCode;
      const country = value.data.country === undefined ? '' : value.data.country;
      if (typeof taxCode !== 'string' || typeof country !== 'string') throw new Error('Legacy tax code and country must be text.');
      const identity = normalizeCustomerTaxIdentity(taxCode, country);
      legacyInventory.push({ ...reference, identity });
      if (identity) candidates.push({ ...reference, identity });
      // A legacy record is never automatically promoted or assumed to be the same entity.
      quarantined.push({ ...reference, index, reason: 'Legacy customer needs an explicit reviewed mapping/archive decision.' });
    } catch (error) {
      quarantined.push({ ...reference, index, reason: error instanceof Error ? error.message : 'Invalid legacy customer.' });
    }
  }
  const groups = new Map<string, Candidate[]>();
  for (const candidate of candidates) groups.set(candidate.identity.key, [...(groups.get(candidate.identity.key) || []), candidate]);
  const duplicates = [...groups].filter(([, members]) => members.length > 1).map(([key, members]) => ({
    key, records: members.map(({ identity: _identity, ...reference }) => reference),
  }));
  const duplicateKeys = new Set(duplicates.map((group) => group.key));
  const proposedClaims = candidates.filter((candidate) => candidate.source === 'workspace' &&
    !duplicateKeys.has(candidate.identity.key) && !repeatedDocuments.has(candidate.docId)).map((candidate) => ({
    documentId: candidate.identity.key,
    data: { schemaVersion: 1 as const, ...candidate.identity, customerId: candidate.customerId, ownerId: candidate.ownerId, revision: 1 },
    sourceDocumentId: candidate.docId,
    requiresServerTimestampAtApply: true,
  }));
  return {
    mode: 'OFFLINE_REVIEW_ONLY' as const,
    schemaVersion: 1 as const,
    inputCount: input.records.length,
    customerCount,
    legacyInventoryProvided: true,
    proposedClaims,
    unidentified,
    tombstones,
    legacyInventory,
    duplicates,
    quarantined,
    readyForReview: quarantined.length === 0 && duplicates.length === 0,
    canEnableReadinessMarker: false as const,
  };
}

export async function runCustomerIdentityPlanner(args = process.argv.slice(2)) {
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    if (!['--input', '--output'].includes(flag) || !args[index + 1] || values.has(flag)) {
      throw new Error('Usage: node scripts/plan-customer-identity.ts --input backup.json [--output identity-review.json]');
    }
    values.set(flag, args[index + 1]);
  }
  const inputPath = values.get('--input');
  if (!inputPath) throw new Error('--input is required. No database is read or changed.');
  const bytes = await readFile(resolve(inputPath));
  const plan = { sourceSha256: createHash('sha256').update(bytes).digest('hex'), ...buildCustomerIdentityPlan(JSON.parse(bytes.toString('utf8'))) };
  const outputPath = values.get('--output');
  if (outputPath) {
    if (resolve(outputPath) === resolve(inputPath)) throw new Error('Output must differ from the original backup.');
    await writeFile(resolve(outputPath), JSON.stringify(plan, null, 2) + '\n', { flag: 'wx' });
  }
  process.stdout.write(JSON.stringify({ mode: plan.mode, customerCount: plan.customerCount, claims: plan.proposedClaims.length,
    unidentified: plan.unidentified.length, duplicates: plan.duplicates.length, quarantined: plan.quarantined.length,
    readyForReview: plan.readyForReview, canEnableReadinessMarker: false, outputWritten: Boolean(outputPath) }) + '\n');
  if (!plan.readyForReview) process.exitCode = 2;
  return plan;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await runCustomerIdentityPlanner();
