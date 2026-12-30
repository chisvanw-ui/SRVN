import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { planWorkspaceMigration, type LegacyWorkspaceExport } from '../src/domain/workspaceAccess.ts';
import type { UserAccount } from '../src/domain/types.ts';

// Offline only: this script imports no Firebase SDK, reads no credentials and has no network write path.
const args = process.argv.slice(2);
const allowed = new Set(['--input', '--output']);
for (let index = 0; index < args.length; index += 2) {
  if (!allowed.has(args[index]) || !args[index + 1]) throw new Error('Usage: node --import tsx scripts/plan-workspace-v2.ts --input backup.json [--output review-plan.json]');
}
const value = (flag: string) => { const index = args.indexOf(flag); return index >= 0 ? args[index + 1] : undefined; };
const inputPath = value('--input');
if (!inputPath) throw new Error('--input is required. No Firestore data is read or changed.');
const bytes = await readFile(resolve(inputPath));
const source = JSON.parse(bytes.toString('utf8')) as { records: LegacyWorkspaceExport[]; users: UserAccount[] };
if (!Array.isArray(source.records) || !Array.isArray(source.users)) throw new Error('Input must contain records[] and users[] from a reviewed export.');
const plan = planWorkspaceMigration(source.records, source.users);
const result = { mode: 'OFFLINE_REVIEW_ONLY', sourceSha256: createHash('sha256').update(bytes).digest('hex'), ...plan };
const outputPath = value('--output');
if (outputPath) {
  if (resolve(inputPath) === resolve(outputPath)) throw new Error('Output must differ from the original backup.');
  await writeFile(resolve(outputPath), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
}
process.stdout.write(JSON.stringify({ mode: result.mode, inputCount: plan.inputCount, converted: plan.converted.length, quarantined: plan.quarantined.length, readyForReview: plan.readyForReview, outputWritten: Boolean(outputPath) }) + '\n');
if (plan.quarantined.length) process.exitCode = 2;
