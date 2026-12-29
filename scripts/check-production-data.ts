import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateProductionEnvironment } from './check-production-env.mjs';
import { normalizeCustomerTaxIdentity } from '../src/domain/customerIdentity.ts';
import { workspaceDocId } from '../src/domain/workspaceAccess.ts';

// This probe has no write interface. Firebase is imported only after explicit
// --live and production configuration validation; ordinary invocation is offline.
const ADMIN_LIMIT = 20;
const REGISTRY_LIMIT = 1;
const TIMEOUT_MS = 20_000;
type Data = Record<string, unknown>;
type Scope = 'FIRESTORE' | 'AUTH' | 'BOOTSTRAP';
export interface ProbeTarget { projectId: string; databaseId: string }
export interface ProbeDocument { id: string; exists: boolean; data: unknown }
export interface ProbeAuthUser { uid: string; email?: string; emailVerified: boolean; disabled: boolean }
export interface ReadOnlyProbeClients {
  getDocuments(paths: string[]): Promise<ProbeDocument[]>;
  listDocuments(collection: 'admins' | 'customer_tax_identities', limit: number): Promise<ProbeDocument[]>;
  getAuthUser(uid: string): Promise<ProbeAuthUser | null>;
  close(): Promise<void>;
}
export interface ProductionDataProbeDependencies {
  env?: Record<string, string | undefined>;
  loadConfig?: () => unknown;
  connect?: (target: ProbeTarget) => Promise<ReadOnlyProbeClients>;
  /** Test injection only; the CLI always uses the fixed 20-second deadline. */
  timeoutMs?: number;
}
type ProbeCode = 'LIVE_REQUIRED' | 'INVALID_ARGUMENTS' | 'CONFIG_READ_FAILED' | 'INVALID_PRODUCTION_CONFIG'
  | 'WORKSPACE_MARKER_NOT_READY' | 'IDENTITY_MARKER_NOT_READY' | 'ACTIVE_VERIFIED_ADMIN_NOT_FOUND_IN_SAMPLE'
  | 'REGISTRY_SAMPLE_EMPTY' | 'REGISTRY_SAMPLE_INCONSISTENT' | 'SAMPLE_CHECKS_PASSED'
  | 'FIRESTORE_READ_PERMISSION_DENIED' | 'AUTH_READ_PERMISSION_DENIED' | 'CREDENTIALS_UNAVAILABLE'
  | 'FIRESTORE_UNAVAILABLE' | 'AUTH_UNAVAILABLE' | 'BOOTSTRAP_UNAVAILABLE' | 'PROBE_TIMEOUT';
export interface ProductionDataProbeReport {
  mode: 'INSTRUCTIONS' | 'LIVE_READ_ONLY';
  sampleOnly: true;
  certifiesFullRegistry: false;
  certifiesWriteIam: false;
  canEnableReadinessMarker: false;
  sampleChecksPassed: boolean;
  code: ProbeCode;
  errorCodes: ProbeCode[];
  projectId?: string;
  databaseId?: string;
  configProblemCount: number;
  limits: { adminMarkers: number; registryClaims: number; timeoutMs: number };
  checks: {
    workspaceV2Ready: boolean | null;
    customerIdentityReady: boolean | null;
    activeVerifiedAdminFound: boolean | null;
    registrySamplePresent: boolean | null;
    registrySampleConsistent: boolean | null;
  };
  counts: { adminMarkersSampled: number; validAdminMarkers: number; activeAdminProfiles: number; authUsersChecked: number; registryClaimsSampled: number };
  adminSampleAtLimit: boolean;
}

export const PRODUCTION_DATA_PROBE_USAGE = [
  'Usage: NODE_ENV=production node scripts/check-production-data.ts --live',
  'Without --live, no Firebase SDK or credentials are initialized and no network probe runs.',
  'Read-only sample: readiness markers, at most 20 Admin markers/profiles/Auth users, and 1 registry claim/customer.',
  'Requires the existing production environment configuration and ADC for the same project and named database as the frontend.',
  'Deadline: 20 seconds, followed by bounded client cleanup. Output excludes customer, user, credential and raw provider data.',
  'SAMPLE ONLY: does not certify the full registry, deployed indexes/rules, write IAM, or permission to enable readiness markers.',
].join('\n');

const object = (value: unknown): value is Data => !!value && typeof value === 'object' && !Array.isArray(value);
const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const positiveRevision = (value: unknown): boolean => Number.isSafeInteger(value) && Number(value) >= 1;
function documentData(doc: ProbeDocument | undefined, expectedId?: string): Data | null {
  return doc?.exists && (!expectedId || doc.id === expectedId) && object(doc.data) ? doc.data : null;
}
class ProbeFailure extends Error {
  readonly code: ProbeCode;
  constructor(code: ProbeCode) { super(code); this.name = 'ProbeFailure'; this.code = code; }
}
function providerFailure(error: unknown, scope: Scope): ProbeFailure {
  if (error instanceof ProbeFailure) return error;
  const code = object(error) ? error.code : undefined;
  if (code === 4 || code === 'deadline-exceeded' || code === 'DEADLINE_EXCEEDED') return new ProbeFailure('PROBE_TIMEOUT');
  if (code === 7 || code === 'permission-denied' || code === 'PERMISSION_DENIED' || code === 'auth/insufficient-permission') {
    return new ProbeFailure(scope === 'AUTH' ? 'AUTH_READ_PERMISSION_DENIED' : 'FIRESTORE_READ_PERMISSION_DENIED');
  }
  if (code === 16 || code === 'unauthenticated' || code === 'UNAUTHENTICATED'
      || code === 'app/invalid-credential' || code === 'auth/invalid-credential') return new ProbeFailure('CREDENTIALS_UNAVAILABLE');
  return new ProbeFailure(scope === 'AUTH' ? 'AUTH_UNAVAILABLE' : scope === 'FIRESTORE' ? 'FIRESTORE_UNAVAILABLE' : 'BOOTSTRAP_UNAVAILABLE');
}

async function connectReadOnly(target: ProbeTarget): Promise<ReadOnlyProbeClients> {
  const [{ initializeApp, applicationDefault, deleteApp }, { getFirestore }, { getAuth }] = await Promise.all([
    import('firebase-admin/app'), import('firebase-admin/firestore'), import('firebase-admin/auth'),
  ]);
  const app = initializeApp({ credential: applicationDefault(), projectId: target.projectId }, 'sunrise-read-only-probe');
  const db = getFirestore(app, target.databaseId);
  const auth = getAuth(app);
  return {
    async getDocuments(paths) {
      const docs = await db.getAll(...paths.map((path) => db.doc(path)));
      return docs.map((doc) => ({ id: doc.id, exists: doc.exists, data: doc.data() ?? null }));
    },
    async listDocuments(collection, limit) {
      const snapshot = await db.collection(collection).limit(limit).get();
      return snapshot.docs.map((doc) => ({ id: doc.id, exists: true, data: doc.data() }));
    },
    async getAuthUser(uid) {
      try {
        const user = await auth.getUser(uid);
        return { uid: user.uid, email: user.email, emailVerified: user.emailVerified, disabled: user.disabled };
      } catch (error) {
        if (object(error) && error.code === 'auth/user-not-found') return null;
        throw error;
      }
    },
    async close() { await db.terminate(); await deleteApp(app); },
  };
}

async function closeWithinDeadline(clients: ReadOnlyProbeClients): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([Promise.resolve().then(() => clients.close()).catch(() => undefined),
      new Promise<void>((resolveClose) => { timer = setTimeout(resolveClose, 1000); })]);
  } finally { if (timer) clearTimeout(timer); }
}

export async function runProductionDataProbe(args: string[] = [], dependencies: ProductionDataProbeDependencies = {}): Promise<ProductionDataProbeReport> {
  const timeoutMs = Number.isInteger(dependencies.timeoutMs) && dependencies.timeoutMs! > 0 && dependencies.timeoutMs! <= 30_000
    ? dependencies.timeoutMs! : TIMEOUT_MS;
  const report: ProductionDataProbeReport = {
    mode: 'INSTRUCTIONS', sampleOnly: true, certifiesFullRegistry: false, certifiesWriteIam: false, canEnableReadinessMarker: false,
    sampleChecksPassed: false, code: 'LIVE_REQUIRED', errorCodes: [], configProblemCount: 0,
    limits: { adminMarkers: ADMIN_LIMIT, registryClaims: REGISTRY_LIMIT, timeoutMs },
    checks: { workspaceV2Ready: null, customerIdentityReady: null, activeVerifiedAdminFound: null, registrySamplePresent: null, registrySampleConsistent: null },
    counts: { adminMarkersSampled: 0, validAdminMarkers: 0, activeAdminProfiles: 0, authUsersChecked: 0, registryClaimsSampled: 0 },
    adminSampleAtLimit: false,
  };
  const issue = (code: ProbeCode) => { if (!report.errorCodes.includes(code)) report.errorCodes.push(code); report.code = report.errorCodes[0]; };
  if (!args.length || args.length === 1 && ['--help', '-h'].includes(args[0])) return report;
  if (args.length !== 1 || args[0] !== '--live') { issue('INVALID_ARGUMENTS'); return report; }
  report.mode = 'LIVE_READ_ONLY';
  const env = dependencies.env ?? process.env;
  let config: Data;
  try {
    const loaded = (dependencies.loadConfig ?? (() => JSON.parse(readFileSync(new URL('../firebase-applet-config.json', import.meta.url), 'utf8'))))();
    if (!object(loaded)) throw new ProbeFailure('CONFIG_READ_FAILED');
    config = loaded;
  } catch { issue('CONFIG_READ_FAILED'); return report; }
  // The common validator also rejects backend/frontend project or database drift.
  const problems = validateProductionEnvironment(env, config);
  const projectId = env.FIREBASE_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT || config.projectId;
  const databaseId = env.FIRESTORE_DATABASE_ID || config.firestoreDatabaseId;
  const identifiersValid = typeof projectId === 'string' && /^[a-z][a-z0-9-]{4,61}[a-z0-9]$/.test(projectId)
    && typeof databaseId === 'string' && (databaseId === '(default)' || /^[a-z][a-z0-9-]{2,61}[a-z0-9]$/.test(databaseId));
  report.configProblemCount = problems.length + (env.NODE_ENV === 'production' ? 0 : 1) + (identifiersValid ? 0 : 1);
  if (report.configProblemCount) { issue('INVALID_PRODUCTION_CONFIG'); return report; }
  const target: ProbeTarget = { projectId: projectId as string, databaseId: databaseId as string };
  report.projectId = target.projectId; report.databaseId = target.databaseId;

  let clients: ReadOnlyProbeClients | undefined;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const read = async <T>(scope: Scope, run: () => Promise<T>): Promise<T> => {
    if (stopped) throw new ProbeFailure('PROBE_TIMEOUT');
    try {
      const result = await run();
      if (stopped) throw new ProbeFailure('PROBE_TIMEOUT');
      return result;
    } catch (error) { throw providerFailure(error, scope); }
  };
  const probe = async () => {
    const connected = await (dependencies.connect ?? connectReadOnly)(target).catch((error) => { throw providerFailure(error, 'BOOTSTRAP'); });
    if (stopped) { await closeWithinDeadline(connected); throw new ProbeFailure('PROBE_TIMEOUT'); }
    clients = connected;
    const markers = await read('FIRESTORE', () => connected.getDocuments(['settings/workspace_sync', 'settings/customer_identity']));
    const workspace = documentData(markers[0], 'workspace_sync');
    const identity = documentData(markers[1], 'customer_identity');
    report.checks.workspaceV2Ready = workspace?.schemaVersion === 2 && workspace.migrationCompleted === true;
    report.checks.customerIdentityReady = identity?.schemaVersion === 1 && identity.migrationCompleted === true;
    if (!report.checks.workspaceV2Ready) issue('WORKSPACE_MARKER_NOT_READY');
    if (!report.checks.customerIdentityReady) issue('IDENTITY_MARKER_NOT_READY');

    const adminMarkers = (await read('FIRESTORE', () => connected.listDocuments('admins', ADMIN_LIMIT))).slice(0, ADMIN_LIMIT);
    report.counts.adminMarkersSampled = adminMarkers.length; report.adminSampleAtLimit = adminMarkers.length === ADMIN_LIMIT;
    const adminIds = adminMarkers.filter((doc) => validId(doc.id) && documentData(doc)?.uid === doc.id).map((doc) => doc.id);
    report.counts.validAdminMarkers = adminIds.length;
    const profiles = adminIds.length ? await read('FIRESTORE', () => connected.getDocuments(adminIds.map((uid) => `users/${uid}`))) : [];
    const activeIds = adminIds.filter((uid, index) => {
      const data = documentData(profiles[index], uid);
      return data?.uid === uid && data.role === 'super_admin' && data.status === 'ACTIVE';
    });
    report.counts.activeAdminProfiles = activeIds.length;
    report.checks.activeVerifiedAdminFound = false;
    for (const uid of activeIds) {
      const user = await read('AUTH', () => connected.getAuthUser(uid));
      report.counts.authUsersChecked += 1;
      if (user?.uid === uid && typeof user.email === 'string' && user.email.trim() && user.emailVerified === true && user.disabled === false) {
        report.checks.activeVerifiedAdminFound = true; break;
      }
    }
    if (!report.checks.activeVerifiedAdminFound) issue('ACTIVE_VERIFIED_ADMIN_NOT_FOUND_IN_SAMPLE');

    const claims = (await read('FIRESTORE', () => connected.listDocuments('customer_tax_identities', REGISTRY_LIMIT))).slice(0, REGISTRY_LIMIT);
    report.counts.registryClaimsSampled = claims.length; report.checks.registrySamplePresent = claims.length === 1;
    if (!claims.length) { issue('REGISTRY_SAMPLE_EMPTY'); return; }
    const claim = documentData(claims[0]);
    report.checks.registrySampleConsistent = false;
    if (!claim || claim.schemaVersion !== 1 || claim.key !== claims[0].id || !validId(claim.customerId)
        || !validId(claim.ownerId) || !positiveRevision(claim.revision)) { issue('REGISTRY_SAMPLE_INCONSISTENT'); return; }
    const customerDocId = workspaceDocId('customer', claim.customerId);
    const [customerDoc] = await read('FIRESTORE', () => connected.getDocuments([`workspace_records/${customerDocId}`]));
    const customer = documentData(customerDoc, customerDocId);
    const payload = customer && object(customer.payload) ? customer.payload : null;
    let matches = false;
    try {
      const tax = payload ? normalizeCustomerTaxIdentity(payload.taxCode as string, payload.country as string) : null;
      matches = customer?.schemaVersion === 2 && customer.kind === 'customer' && customer.entityId === claim.customerId
        && customer.deleted === false && positiveRevision(customer.revision) && payload?.id === claim.customerId
        && customer.ownerId === claim.ownerId && payload.ownerId === claim.ownerId
        && !!tax && tax.key === claim.key && tax.countryCode === claim.countryCode && tax.normalizedTaxCode === claim.normalizedTaxCode;
    } catch { /* Invalid identity is reported without echoing any source data. */ }
    report.checks.registrySampleConsistent = matches;
    if (!matches) issue('REGISTRY_SAMPLE_INCONSISTENT');
  };
  try {
    await Promise.race([Promise.resolve().then(probe), new Promise<never>((_, reject) => {
      timer = setTimeout(() => { stopped = true; reject(new ProbeFailure('PROBE_TIMEOUT')); }, timeoutMs);
    })]);
    if (!report.errorCodes.length) { report.sampleChecksPassed = true; report.code = 'SAMPLE_CHECKS_PASSED'; }
  } catch (error) { issue(providerFailure(error, 'BOOTSTRAP').code); }
  finally {
    stopped = true;
    if (timer) clearTimeout(timer);
    if (clients) await closeWithinDeadline(clients);
  }
  return report;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = await runProductionDataProbe(process.argv.slice(2));
  if (report.code === 'LIVE_REQUIRED') process.stdout.write(PRODUCTION_DATA_PROBE_USAGE + '\n');
  else {
    const exitCode = report.sampleChecksPassed ? 0 : 2;
    // A pending SDK RPC must not keep the standalone process alive after its
    // deadline/report. The completion callback lets stdout flush before exit.
    process.stdout.write(JSON.stringify(report, null, 2) + '\n', () => process.exit(exitCode));
  }
}
