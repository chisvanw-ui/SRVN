import { describe, expect, it, vi } from 'vitest';
import {
  MAX_BULK_INVITATIONS, MAX_BULK_INVITE_INPUT_LENGTH,
  createBulkInviteRunner, parseBulkInvitations, prepareBulkInviteResults,
} from '../bulkInvitations';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

describe('bulk invitation preview', () => {
  it('reads plain emails, Vietnamese Name <email> and Excel Name-tab-Email without losing names', () => {
    const preview = parseBulkInvitations('\ufeff  PLAIN@Example.com  \r\nNguyễn An <An@Example.com>\r\nTrần Bình\tBINH@example.com\r\n\r\n');
    expect(preview.rows.map(({ lineNumber, email, displayName, validation }) => ({ lineNumber, email, displayName, validation }))).toEqual([
      { lineNumber: 1, email: 'plain@example.com', displayName: '', validation: 'VALID' },
      { lineNumber: 2, email: 'an@example.com', displayName: 'Nguyễn An', validation: 'VALID' },
      { lineNumber: 3, email: 'binh@example.com', displayName: 'Trần Bình', validation: 'VALID' },
    ]);
    expect(parseBulkInvitations('"Nguyễn, An" <an@example.com>').rows[0].displayName).toBe('Nguyễn, An');
  });

  it('marks case-insensitive duplicates and existing invitations/accounts separately', () => {
    const preview = parseBulkInvitations('a@example.com\nOther name <A@EXAMPLE.COM>\nrevoked@example.com\nsuspended@example.com', {
      inviteEmails: ['REVOKED@example.com'], accountEmails: ['suspended@example.com'],
    });
    expect(preview.validCount).toBe(1);
    expect(preview.duplicateCount).toBe(3);
    expect(preview.rows[1]).toMatchObject({ issue: 'DUPLICATE_EMAIL', duplicateOf: 1 });
    expect(preview.rows[2].issue).toBe('EXISTING_INVITE');
    expect(preview.rows[3].issue).toBe('EXISTING_ACCOUNT');
  });

  it('identifies legacy document ID collisions instead of treating different addresses as the same email', () => {
    const preview = parseBulkInvitations('a.b@example.com\na+b@example.com\nnew+tag@example.com');
    expect(preview.rows[0].validation).toBe('VALID');
    expect(preview.rows[1]).toMatchObject({ email: 'a+b@example.com', validation: 'INVALID', issue: 'ID_COLLISION' });
    expect(preview.rows[2].email).toBe('new+tag@example.com');
    expect(parseBulkInvitations('a+b@example.com', { inviteEmails: ['a.b@example.com'] }).rows[0].issue).toBe('ID_COLLISION');
  });

  it.each([
    ['a@example.com;', 'EMAIL'],
    ['a@example.com,b@example.com', 'EMAIL'],
    ['Missing email <broken>', 'EMAIL'],
    ['Name\ta@example.com\textra-column', 'FORMAT'],
    [`${'x'.repeat(121)} <a@example.com>`, 'NAME'],
    ['Name <a@example.com> unexpected', 'FORMAT'],
  ])('does not silently accept or truncate malformed input %s', (input, issue) => {
    const preview = parseBulkInvitations(input);
    expect(preview.rows[0]).toMatchObject({ validation: 'INVALID', issue });
    expect(preview.validCount).toBe(0);
  });

  it('enforces the 30-row limit without silently dropping the extra person', () => {
    const lines = Array.from({ length: MAX_BULK_INVITATIONS }, (_, index) => `staff${index}@example.com`);
    expect(parseBulkInvitations(lines.join('\n')).overLimit).toBe(false);
    const tooMany = parseBulkInvitations([...lines, 'last@example.com'].join('\n'));
    expect(tooMany.overLimit).toBe(true);
    expect(tooMany.rows).toHaveLength(31);
    expect(tooMany.rows.at(-1)?.email).toBe('last@example.com');
    expect(parseBulkInvitations(' '.repeat(MAX_BULK_INVITE_INPUT_LENGTH + 1)).inputTooLong).toBe(true);
  });
});

describe('bulk invitation execution', () => {
  it('keeps partial successes and retries only failed rows, never duplicates or invalid rows', async () => {
    const preview = parseBulkInvitations('a@example.com\nb@example.com\nc@example.com\nA@example.com\ninvalid');
    const runner = createBulkInviteRunner<{ id: string }>();
    let failB = true;
    const create = vi.fn(async (row: typeof preview.rows[number]) => {
      if (row.email === 'b@example.com' && failB) throw Object.assign(new Error('Temporary network error'), { code: 'unavailable' });
      return { id: row.email };
    });
    const first = await runner.run({ results: prepareBulkInviteResults(preview.rows), retryFailed: false, create, isCurrent: () => true });
    expect(first.results.map((result) => result.status)).toEqual(['CREATED', 'FAILED', 'CREATED', 'SKIPPED', 'SKIPPED']);
    const firstInvite = first.results[0].invite;
    failB = false;
    const retried = await runner.run({ results: first.results, retryFailed: true, create, isCurrent: () => true });
    expect(create.mock.calls.map(([row]) => row.email)).toEqual(['a@example.com', 'b@example.com', 'c@example.com', 'b@example.com']);
    expect(retried.results[0].invite).toBe(firstInvite);
    expect(retried.results[1]).toMatchObject({ status: 'CREATED', attempts: 2 });
    expect(retried.results[0].attempts).toBe(1);
  });

  it('locks concurrent clicks while a write is in flight', async () => {
    const rows = prepareBulkInviteResults<{ id: string }>(parseBulkInvitations('a@example.com').rows);
    const pending = deferred<{ id: string }>();
    const create = vi.fn(() => pending.promise);
    const runner = createBulkInviteRunner<{ id: string }>();
    const first = runner.run({ results: rows, retryFailed: false, create, isCurrent: () => true });
    expect(runner.running).toBe(true);
    const second = await runner.run({ results: rows, retryFailed: false, create, isCurrent: () => true });
    expect(second.started).toBe(false);
    expect(create).toHaveBeenCalledOnce();
    pending.resolve({ id: 'a' });
    expect((await first).results[0].status).toBe('CREATED');
    expect(runner.running).toBe(false);
  });

  it('stops before the first write if access or the session is no longer current', async () => {
    const create = vi.fn();
    const onProgress = vi.fn();
    const runner = createBulkInviteRunner();
    const outcome = await runner.run({ results: prepareBulkInviteResults(parseBulkInvitations('a@example.com').rows), retryFailed: false, create, onProgress, isCurrent: () => false });
    expect(outcome.interrupted).toBe(true);
    expect(create).not.toHaveBeenCalled();
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('does not publish a late success or start the next row after a UID change/unmount', async () => {
    const rows = prepareBulkInviteResults<{ id: string }>(parseBulkInvitations('a@example.com\nb@example.com').rows);
    const pending = deferred<{ id: string }>();
    let current = true;
    const create = vi.fn(() => pending.promise);
    const onProgress = vi.fn();
    const runner = createBulkInviteRunner<{ id: string }>();
    const running = runner.run({ results: rows, retryFailed: false, create, onProgress, isCurrent: () => current });
    expect(onProgress).toHaveBeenCalledOnce(); // Only the first row's CREATING state.
    current = false;
    pending.resolve({ id: 'already-committed' });
    const outcome = await running;
    expect(outcome.interrupted).toBe(true);
    expect(create).toHaveBeenCalledOnce();
    expect(onProgress).toHaveBeenCalledOnce();
    expect(outcome.results[1]).toMatchObject({ status: 'READY', attempts: 0 });
  });

  it('checks the session again between two completed writes', async () => {
    let current = true;
    const create = vi.fn(async (row) => ({ id: row.email }));
    const runner = createBulkInviteRunner<{ id: string }>();
    const outcome = await runner.run({
      results: prepareBulkInviteResults(parseBulkInvitations('a@example.com\nb@example.com').rows), retryFailed: false, create,
      isCurrent: () => current,
      onProgress: (_results, changed) => { if (changed.status === 'CREATED') current = false; },
    });
    expect(outcome.interrupted).toBe(true);
    expect(create).toHaveBeenCalledOnce();
  });

  it('refuses an oversized batch before calling the write adapter', async () => {
    const create = vi.fn();
    const rows = parseBulkInvitations(Array.from({ length: 31 }, (_, index) => `staff${index}@example.com`).join('\n')).rows;
    await expect(createBulkInviteRunner().run({ results: prepareBulkInviteResults(rows), retryFailed: false, create, isCurrent: () => true })).rejects.toThrow('30');
    expect(create).not.toHaveBeenCalled();
  });
});
