/**
 * Cache key builders for the site output cache.
 *
 * Site cache keys are scoped by key layout version, runner OS, CPU
 * architecture and (when supplied) the toolchain version, so a cache created
 * on one platform or toolchain is never restored on another. The content hash
 * already covers the manifest, source files, extra inputs and dependency
 * manifests (Gemfile / Gemfile.lock).
 */

import { CacheConstants } from './constants.js';

export interface ISiteCacheKeyScope {
  /** Runner OS name (defaults to process.platform) */
  readonly platform?: string;
  /** Runner architecture (defaults to process.arch) */
  readonly arch?: string;
  /** Optional toolchain version mixed into the key */
  readonly toolchainVersion?: string;
}

/**
 * Normalize a key segment so it cannot contain key separators, commas or
 * whitespace (GitHub cache keys disallow commas and are length-limited).
 */
export function sanitizeKeySegment(value: string): string {
  return value
    .trim()
    .replace(/[^A-Za-z0-9._+-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Build the site cache key prefix for the current platform scope, without a
 * trailing separator.
 */
export function buildSiteCacheKeyPrefix(
  scope: ISiteCacheKeyScope = {}
): string {
  const platform =
    sanitizeKeySegment(scope.platform ?? process.platform) || 'unknown';
  const arch = sanitizeKeySegment(scope.arch ?? process.arch) || 'unknown';
  const base = `${CacheConstants.SITE_CACHE_KEY_PREFIX}${CacheConstants.SITE_CACHE_KEY_VERSION}-${platform}-${arch}`;
  const toolchain = sanitizeKeySegment(scope.toolchainVersion ?? '');
  return toolchain ? `${base}-${toolchain}` : base;
}

/**
 * Build the exact site cache key for a content hash.
 */
export function buildSiteCacheKey(prefix: string, hash: string): string {
  return `${prefix}-${hash}`;
}

/**
 * Restore keys for the scoped site cache prefix. The trailing dash keeps
 * restores within the same platform/architecture/toolchain scope.
 */
export function buildSiteCacheRestoreKeys(prefix: string): string[] {
  return [`${prefix}-`];
}
