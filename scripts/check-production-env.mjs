import 'dotenv/config';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function validateProductionEnvironment(env, firebaseConfig = {}) {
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
  if (env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST) problems.push('Emulator endpoints must not be set in production.');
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
