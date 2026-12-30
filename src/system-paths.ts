/**
 * Cache path selection for system assets.
 *
 * Paths are selected by user/platform accessibility, not by whether they
 * already exist: on a fresh runner the metanorma directories do not exist yet
 * and must still be restored into. At the same time, paths that this user
 * cannot access (such as /root/... on a non-root runner) must never be passed
 * to the cache toolkit.
 */

import * as fs from 'fs';
import * as path from 'path';

export interface ICachePathEntry {
  /** Path as configured (for example ~/.metanorma), used as a stable label */
  readonly configPath: string;
  /** Path with ~ expanded (or unchanged when not a tilde path) */
  readonly expandedPath: string;
}

export interface ICachePathSelectionOptions {
  /** Home directory override (defaults to HOME / USERPROFILE) */
  readonly home?: string;
  /** Whether the current user is root (defaults to process.getuid() === 0) */
  readonly isRoot?: boolean;
  /** Accessibility probe override for testing */
  readonly canAccessDirectory?: (directory: string) => boolean;
}

/**
 * Check whether a configured path uses the ~ home shorthand.
 */
export function isTildePath(filePath: string): boolean {
  return (
    filePath === '~' || filePath.startsWith('~/') || filePath.startsWith('~\\')
  );
}

/**
 * Expand a leading ~ to the home directory. Returns undefined when the path
 * needs a home directory that is not available.
 */
export function expandTilde(
  filePath: string,
  home: string
): string | undefined {
  if (!isTildePath(filePath)) {
    return filePath;
  }
  if (!home) {
    return undefined;
  }
  if (filePath === '~') {
    return home;
  }
  return path.join(home, filePath.slice(2));
}

/**
 * Default accessibility probe: the directory must exist, be a directory, and
 * be readable, writable and searchable so a restore can create missing
 * children inside it.
 */
export function defaultCanAccessDirectory(directory: string): boolean {
  try {
    if (!fs.statSync(directory).isDirectory()) {
      return false;
    }
    fs.accessSync(
      directory,
      fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK
    );
    return true;
  } catch {
    return false;
  }
}

function isRunningAsRoot(): boolean {
  return typeof process.getuid === 'function' && process.getuid() === 0;
}

function homeIsRoot(home: string): boolean {
  return home.replace(/[\\/]+$/, '') === '/root';
}

/**
 * Select cache paths that this user can access, regardless of whether they
 * currently exist.
 *
 * - HOME-expanded paths (~/...) are always selected: they belong to the
 *   current user and the cache restore creates them when missing.
 * - System paths (/root/..., /config/fonts) are selected only when running as
 *   root, when HOME is /root, or when their parent directory is accessible.
 *   This excludes inaccessible /root paths on non-root runners while still
 *   allowing restore into nonexistent /config/fonts when its parent exists.
 *
 * Duplicate expanded paths are collapsed (for example ~/.metanorma and
 * /root/.metanorma when HOME=/root).
 */
export function selectAccessibleCachePaths(
  cachePaths: readonly string[],
  options: ICachePathSelectionOptions = {}
): ICachePathEntry[] {
  const home =
    options.home ?? process.env.HOME ?? process.env.USERPROFILE ?? '';
  const isRoot = options.isRoot ?? isRunningAsRoot();
  const canAccessDirectory =
    options.canAccessDirectory ?? defaultCanAccessDirectory;
  const rootHome = homeIsRoot(home);

  const selected: ICachePathEntry[] = [];
  const seen = new Set<string>();

  for (const configPath of cachePaths) {
    const expandedPath = expandTilde(configPath, home);
    if (!expandedPath) {
      continue;
    }

    if (!isTildePath(configPath)) {
      const accessible =
        isRoot || rootHome || canAccessDirectory(path.dirname(expandedPath));
      if (!accessible) {
        continue;
      }
    }

    if (seen.has(expandedPath)) {
      continue;
    }
    seen.add(expandedPath);
    selected.push({ configPath, expandedPath });
  }

  return selected;
}
