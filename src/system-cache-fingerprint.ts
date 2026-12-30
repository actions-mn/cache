/**
 * Content fingerprint for system cache paths.
 *
 * The fingerprint is mixed into the cache key so saved caches are immutable
 * but can still roll forward when their content changes, and identical
 * content is not uploaded again under a new key.
 */

import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { ICachePathEntry } from './system-paths.js';

function toPosixPath(filePath: string): string {
  return filePath.split(path.sep).join('/').replace(/\\/g, '/');
}

function sortDirents(entries: fs.Dirent[]): fs.Dirent[] {
  return entries.sort((first, second) =>
    first.name < second.name ? -1 : first.name > second.name ? 1 : 0
  );
}

function listDirectoryEntries(
  rootDirectory: string,
  relativeDirectory = ''
): string[] {
  const results: string[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(path.join(rootDirectory, relativeDirectory), {
      withFileTypes: true,
    });
  } catch {
    return results;
  }

  for (const entry of sortDirents(entries)) {
    const relativePath = relativeDirectory
      ? path.join(relativeDirectory, entry.name)
      : entry.name;
    if (entry.isDirectory()) {
      results.push(...listDirectoryEntries(rootDirectory, relativePath));
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      results.push(relativePath);
    }
  }

  return results;
}

function hashPath(
  hash: crypto.Hash,
  label: string,
  absolutePath: string,
  stat: fs.Stats
): void {
  if (stat.isSymbolicLink()) {
    try {
      const target = fs.readlinkSync(absolutePath);
      hash.update(`link:${label}\0${target}\0`);
    } catch {
      // Unreadable link is skipped rather than failing the cache save
    }
    return;
  }

  if (!stat.isFile()) {
    return;
  }

  try {
    const content = fs.readFileSync(absolutePath);
    hash.update(`file:${label}\0${content.length}\0`);
    hash.update(content);
    hash.update('\0');
  } catch {
    // Unreadable file is skipped rather than failing the cache save
  }
}

/**
 * Compute a deterministic fingerprint of the selected cache paths that
 * currently exist. Relative paths are mixed with contents so renames change
 * the fingerprint, and the configured path is used as a stable root label so
 * the fingerprint does not depend on the runner's home directory.
 *
 * Returns undefined when none of the selected paths exist.
 */
export function computeSystemCacheFingerprint(
  entries: readonly ICachePathEntry[]
): string | undefined {
  const hash = crypto.createHash('sha256');
  let hashedAny = false;

  for (const entry of entries) {
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(entry.expandedPath);
    } catch {
      continue;
    }

    if (stat.isDirectory()) {
      hashedAny = true;
      hash.update(`dir:${entry.configPath}\0`);
      for (const relativePath of listDirectoryEntries(entry.expandedPath)) {
        const absolutePath = path.join(entry.expandedPath, relativePath);
        let childStat: fs.Stats;
        try {
          childStat = fs.lstatSync(absolutePath);
        } catch {
          continue;
        }
        hashPath(
          hash,
          `${entry.configPath}/${toPosixPath(relativePath)}`,
          absolutePath,
          childStat
        );
      }
    } else if (stat.isFile() || stat.isSymbolicLink()) {
      hashedAny = true;
      hashPath(hash, entry.configPath, entry.expandedPath, stat);
    }
  }

  if (!hashedAny) {
    return undefined;
  }
  return hash.digest('hex');
}
