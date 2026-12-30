/**
 * One authoritative originals store per installation. Changing the provider is
 * a migration, never an automatic failover. Only server code reads these values.
 * @typedef {{ provider: 'disk', directory: string } | { provider: 'supabase', url: string, secretKey: string, bucket: string }} PrivateFileStorageConfig
 */

/** @param {Record<string, string | undefined>} env
 * @returns {PrivateFileStorageConfig} */
export function readPrivateFileStorageConfig(env = process.env) {
  const provider = env.SRVN_FILES_PROVIDER || 'disk';
  if (provider === 'disk') return { provider, directory: env.SRVN_FILES_DIR || '' };
  if (provider !== 'supabase') throw new Error('SRVN_FILES_PROVIDER must be disk or supabase.');

  // A hosted project origin only: no user-controlled paths, credentials, ports,
  // redirects, local endpoints or lookalike domains may receive the secret key.
  const url = env.SUPABASE_URL || '';
  if (url !== url.trim() || !/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url)) {
    throw new Error('SUPABASE_URL must be the canonical HTTPS hosted project origin, without a trailing slash.');
  }
  const secretKey = env.SUPABASE_SECRET_KEY || '';
  if (secretKey !== secretKey.trim() || secretKey.length < 32 || secretKey.length > 512 || !/^sb_secret_[A-Za-z0-9_-]+$/.test(secretKey)) {
    throw new Error('SUPABASE_SECRET_KEY must be a server-side secret key (sb_secret_...), never a publishable or legacy JWT key.');
  }
  const bucket = env.SRVN_FILES_BUCKET || '';
  if (bucket !== bucket.trim() || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
    throw new Error('SRVN_FILES_BUCKET must contain 3–63 lowercase letters, digits or hyphens, with an alphanumeric first and last character.');
  }
  return { provider, url, secretKey, bucket };
}
