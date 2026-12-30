import fs from 'node:fs';
import path from 'node:path';
import allowlist from './publicAssetAllowlist.json' with { type: 'json' };

// Imported reference media stays in source control; only reviewed UI assets
// may enter the public build. Python packaging reads the same JSON allowlist.
export const IMPORTED_PUBLIC_ASSET_ROOT = allowlist.namespace;
if (IMPORTED_PUBLIC_ASSET_ROOT !== 'assets/aistudio'
  || !Array.isArray(allowlist.publicFiles) || !allowlist.publicFiles.length
  || allowlist.publicFiles.some((name) => typeof name !== 'string' || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(name))
  || new Set(allowlist.publicFiles).size !== allowlist.publicFiles.length
  || !Array.isArray(allowlist.codeOnlyFiles) || allowlist.codeOnlyFiles.some((name) => !allowlist.publicFiles.includes(name))) {
  throw new Error('Invalid imported public asset allowlist.');
}
const publicPaths = new Set(allowlist.publicFiles.map((name) => `${IMPORTED_PUBLIC_ASSET_ROOT}/${name}`));

export function isAllowedImportedPublicAsset(relativePath: string): boolean {
  return publicPaths.has(relativePath);
}

// Classification only, never a filesystem lookup. After URL decoding, exact
// allowlist matching rejects alternate case and Windows trailing-dot/ADS aliases.
export function isImportedPublicAssetPath(value: string): boolean {
  const segments = path.posix.normalize(value.replace(/\\/g, '/')).split('/').filter(Boolean);
  const windowsSegment = (segment = '') => segment.split(':')[0].replace(/[ .]+$/g, '').toLowerCase();
  const normalized = segments.map(windowsSegment);
  const namespaceAt = (index: number) => normalized[index] === 'assets' && normalized[index + 1] === 'aistudio';
  if (namespaceAt(0) || (normalized[0] === 'public' && namespaceAt(1))) return true;
  // Vite also serves files through their project-relative public/ path and
  // /@fs/<absolute-project>/public/ path. Neither alias is a public UI URL.
  return normalized[0] === '@fs'
    && normalized.some((segment, index) => segment === 'public' && namespaceAt(index + 1));
}

/** Remove unreviewed files from generated output only, before PWA precaching. */
export function filterImportedBuildAssets(outputDirectory: string): void {
  const output = path.resolve(outputDirectory);
  if (!fs.existsSync(output)) return;
  const outputInfo = fs.lstatSync(output);
  if (outputInfo.isSymbolicLink() || !outputInfo.isDirectory()) {
    throw new Error('Imported build assets must be inside the regular output directory.');
  }
  const unpublished: string[] = [];
  function scan(directory: string, segments: string[] = []): void {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      // Reject links before deleting anything, including linked parent folders.
      if (entry.isSymbolicLink()) throw new Error('Imported build assets must be inside the regular output directory.');
      const relative = [...segments, entry.name];
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) scan(absolute, relative);
      else if (entry.isFile()) {
        const pathname = relative.join('/');
        if (isImportedPublicAssetPath(pathname) && !isAllowedImportedPublicAsset(pathname)) unpublished.push(absolute);
      }
    }
  }
  scan(output);
  for (const filename of unpublished) fs.unlinkSync(filename);
}
