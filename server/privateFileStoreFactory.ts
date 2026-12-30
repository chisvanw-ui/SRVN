import { DiskFileStore, type PrivateFileStore } from './privateFileStore.ts';
import { readPrivateFileStorageConfig } from './privateFileStorageConfig.mjs';
import { SupabasePrivateFileStore } from './supabasePrivateFileStore.ts';

export function createPrivateFileStore(env = process.env): PrivateFileStore {
  const config = readPrivateFileStorageConfig(env);
  return config.provider === 'disk' ? new DiskFileStore(config.directory) : new SupabasePrivateFileStore(config);
}
