import { readFileSync } from 'node:fs';
import { applicationDefault, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

// This file contains only public project identifiers. Server credentials come
// from ADC / GOOGLE_APPLICATION_CREDENTIALS, never from the browser config.
function projectConfig(): { projectId?: string; firestoreDatabaseId?: string } {
  return JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'));
}

function serverApp() {
  const existing = getApps().find((app) => app.name === 'sunrise-server');
  if (existing) return existing;
  const config = projectConfig();
  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || config.projectId;
  if (!projectId) throw new Error('Firebase server project ID is not configured.');
  return initializeApp({ credential: applicationDefault(), projectId }, 'sunrise-server');
}

export function getServerAuth() {
  return getAuth(serverApp());
}

export function getServerDb() {
  const databaseId = process.env.FIRESTORE_DATABASE_ID || projectConfig().firestoreDatabaseId || '(default)';
  return getFirestore(serverApp(), databaseId);
}
