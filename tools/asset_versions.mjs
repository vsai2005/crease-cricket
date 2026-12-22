import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const sha256 = (bytes, encoding = 'hex') => createHash('sha256').update(bytes).digest(encoding);

/** The ?v= in a file's address. It changes only when the content does, so an update downloads only the changed files. */
export const versionOf = (sha) => sha.slice(0, 12);

/** Address to version, for every file in public/assets. */
export function assetVersions(publicDirectory = 'public') {
  const versions = {};
  const visit = (path) => {
    for (const entry of readdirSync(join(publicDirectory, path), { withFileTypes: true })) {
      const next = `${path}/${entry.name}`;
      if (entry.isDirectory()) visit(next);
      else if (entry.isFile() && !entry.name.startsWith('.')) versions[`/${next}`] = versionOf(sha256(readFileSync(join(publicDirectory, next))));
    }
  };
  visit('assets');
  return versions;
}
