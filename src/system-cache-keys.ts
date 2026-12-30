/**
 * Cache key builders for system cache groups.
 *
 * Keys are versioned and scoped by OS/architecture so caches never collide
 * across platforms. The main step restores with a run-scoped primary key plus
 * prefix restore keys (including the legacy bare group key); the post step
 * saves under a content-fingerprinted key so immutable GitHub caches can roll
 * forward when their content changes.
 */

import { SYSTEM_CACHE_KEY_VERSION } from './constants.js';

/**
 * Build the versioned OS/architecture key prefix for a cache group.
 */
export function buildSystemCacheKeyPrefix(
  groupKey: string,
  platform: string = process.platform,
  arch: string = process.arch
): string {
  return `${groupKey}-${SYSTEM_CACHE_KEY_VERSION}-${platform}-${arch}`;
}

/**
 * Build the run-scoped primary key used for the restore lookup. It is not
 * saved (saves use the content key), so it only avoids matching a stale key.
 */
export function buildRestorePrimaryKey(prefix: string): string {
  const runId = process.env.GITHUB_RUN_ID || 'local';
  const runAttempt = process.env.GITHUB_RUN_ATTEMPT || '0';
  return `${prefix}-${runId}-${runAttempt}`;
}

/**
 * Restore keys: the rolling prefix first, then the legacy bare key so older
 * caches remain restorable during the transition.
 */
export function buildRestoreKeys(prefix: string, legacyKey: string): string[] {
  return [`${prefix}-`, legacyKey];
}

/**
 * Build the content-addressed key under which a group is saved.
 */
export function buildContentKey(prefix: string, fingerprint: string): string {
  return `${prefix}-${fingerprint}`;
}
