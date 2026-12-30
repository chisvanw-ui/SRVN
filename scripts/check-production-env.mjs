import 'dotenv/config';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readPrivateFileStorageConfig } from '../server/privateFileStorageConfig.mjs';

function insideDirectory(root, candidate) {
  const relative = path.relative(root, candidate);
  return !relative || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative));
}

/** Validate location only; effective service ACLs and backup/restore need host checks. */
export function validPrivateFilesDirectory(value, appDirectory = process.cwd()) {
  if (typeof value !== 'string' || !value || value !== value.trim() || !path.isAbsolute(value) || /[\u0000-\u001f\u007f]/.test(value)) return false;
  if (process.platform === 'win32' && (!/^[A-Za-z]:[\\/]/.test(value) || value.slice(2).includes(':') || value.split(/[\\/]/).slice(1).some((part) => /[. ]$/.test(part)))) return false;
  try {
    const directory = path.resolve(value);
    if (lstatSync(directory).isSymbolicLink() || !lstatSync(directory).isDirectory()) return false;
    const normalize = (entry) => process.platform === 'win32' ? entry.toLowerCase() : entry;
    const actual = realpathSync(directory);
    // Canonical resolution includes all ancestors, without reading unrelated
    // parent directories outside an isolated runtime's filesystem permissions.
    if (normalize(actual) !== normalize(directory)) return false;
    const application = realpathSync(appDirectory);
    return !insideDirectory(application, actual) && !insideDirectory(actual, application);
  } catch { return false; }
}

export function validateProductionEnvironment(env, firebaseConfig = {}, appDirectory = process.cwd()) {
  if (env.NODE_ENV !== 'production') return [];
  const problems = [];
  if (Number(process.versions.node.split('.')[0]) !== 24) problems.push('Use the supported Node.js 24 runtime.');
  try {
    const url = new URL(env.APP_URL || '');
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || (url.pathname !== '' && url.pathname !== '/')) throw new Error();
  } catch { problems.push('APP_URL must be the public HTTPS origin without a path or query.'); }
  if (!env.SESSION_SECRET || env.SESSION_SECRET.trim().length < 32) problems.push('Set SESSION_SECRET to a unique value with at least 32 characters.');
  if (env.ENABLE_QA_LOGIN === 'true' || env.QA_DEMO_PASSWORD) problems.push('Remove QA credentials and disable ENABLE_QA_LOGIN in production.');
  const projectId = env.FIREBASE_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT || firebaseConfig.projectId;
  const databaseId = env.FIRESTORE_DATABASE_ID || firebaseConfig.firestoreDatabaseId;
  if (!projectId) problems.push('Configure the Firebase project ID.');
  if (!databaseId) problems.push('Configure the Firestore database ID explicitly.');
  if (firebaseConfig.projectId && projectId !== firebaseConfig.projectId) problems.push('Backend Firebase project must match firebase-applet-config.json used by the frontend.');
  if (firebaseConfig.firestoreDatabaseId && databaseId !== firebaseConfig.firestoreDatabaseId) problems.push('Backend Firestore database must match firebase-applet-config.json used by the frontend.');
  if (env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST || env.STORAGE_EMULATOR_HOST || env.FIREBASE_STORAGE_EMULATOR_HOST) problems.push('Emulator endpoints must not be set in production.');
  try {
    const storage = readPrivateFileStorageConfig(env);
    if (storage.provider === 'disk') {
      if (env.K_SERVICE || env.RENDER || env.DYNO) {
        problems.push('Cloud production requires SRVN_FILES_PROVIDER=supabase with private cloud storage; a local disk cannot store private originals.');
      } else if (!validPrivateFilesDirectory(storage.directory, appDirectory)) {
        problems.push('SRVN_FILES_DIR must be an existing absolute private directory outside the application tree, with no symlink or junction ancestors.');
      }
    }
  } catch {
    // Report setting names only: provider errors must never echo a key or URL.
    problems.push('Configure SRVN_FILES_PROVIDER and its required settings: SRVN_FILES_DIR for disk, or SUPABASE_URL, SUPABASE_SECRET_KEY and SRVN_FILES_BUCKET for supabase.');
  }
  if (env.SMTP_HOST) {
    const port = Number(env.SMTP_PORT || 587);
    if (!Number.isInteger(port) || port < 1 || port > 65535) problems.push('SMTP_PORT must be a valid TCP port.');
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(env.SMTP_FROM || '')) problems.push('SMTP_FROM must be a valid sender email address.');
    if (!env.SMTP_USER || !env.SMTP_PASS) problems.push('Configure both SMTP_USER and SMTP_PASS; unauthenticated SMTP relay is not supported.');
    if (port != 465 && env.SMTP_SECURE !== 'true' && env.SMTP_REQUIRE_TLS === 'false') problems.push('SMTP must use TLS or require STARTTLS.');
  }
  return problems;
}

export function assertProductionEnvironment(env = process.env, firebaseConfig) {
  if (env.NODE_ENV !== 'production') return;
  const config = firebaseConfig ?? JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'));
  const problems = validateProductionEnvironment(env, config);
  if (problems.length) throw new Error(`Production configuration is incomplete:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const config = JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'));
  const problems = validateProductionEnvironment(process.env, config);
  if (problems.length) {
    console.error(`Production configuration is incomplete:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
    process.exitCode = 1;
  } else console.log(process.env.NODE_ENV === 'production' ? 'Production environment structure validated. Credentials and provider access still require a deployment check.' : 'Development mode: production preflight skipped.');
}
