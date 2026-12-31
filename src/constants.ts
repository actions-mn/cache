/**
 * State constants for cache management
 */

export const CacheConstants = {
  SITE_CACHE_KEY_PREFIX: 'metanorma-site-cache-',
  /**
   * Version segment for site cache keys. Bumped when the key layout or the
   * key scope changes, so entries from older layouts are never reused.
   */
  SITE_CACHE_KEY_VERSION: 'v2',
} as const;

/**
 * Version prefix for system cache keys. Bump when the cache layout or the
 * key scheme changes in a way that should not reuse older entries.
 */
export const SYSTEM_CACHE_KEY_VERSION = 'v3';

/**
 * Action state key under which the main step records the system cache
 * decisions for the post step.
 */
export const SYSTEM_CACHE_STATE_NAME = 'system_cache_state';

/**
 * Action state key under which the main step records the site cache key,
 * resolved site path and exact-hit status for the post step.
 */
export const SITE_CACHE_STATE_NAME = 'site_cache_state';

/**
 * Individual cache groups for metanorma-related assets
 * Each group is cached independently to avoid cascading failures
 */
export const SYSTEM_CACHE_GROUPS = {
  metanorma: {
    key: 'metanorma-home',
    paths: ['~/.metanorma', '/root/.metanorma'],
  },
  relaton: {
    key: 'metanorma-relaton',
    paths: ['~/.relaton', '/root/.relaton'],
  },
  fontist: {
    key: 'metanorma-fontist',
    paths: ['~/.fontist', '/config/fonts', '/root/.fontist'],
  },
  workgroup: {
    key: 'metanorma-ietf-workgroup-cache',
    paths: [
      '~/.metanorma-ietf-workgroup-cache.json',
      '/root/.metanorma-ietf-workgroup-cache.json',
    ],
  },
} as const;

/**
 * @deprecated Use SYSTEM_CACHE_GROUPS instead - retained for backward
 * compatibility and slated for removal in a future release
 * Legacy system cache paths (kept for backward compatibility)
 */
export const SYSTEM_CACHE_PATHS = [
  '~/.metanorma',
  '/root/.metanorma',
  '~/.relaton',
  '/root/.relaton',
  '~/.fontist',
  '/config/fonts',
  '/root/.fontist',
  '~/.metanorma-ietf-workgroup-cache.json',
  '/root/.metanorma-ietf-workgroup-cache.json',
] as const;

/**
 * Output names for GitHub Actions
 */
export const Outputs = {
  CACHE_SITE_CACHE_HIT: 'cache-site-cache-hit',
  CACHE_SITE_CACHE_KEY: 'cache-site-cache-key',
  CACHE_SITE_MATCHED_KEY: 'cache-site-matched-key',
  HASH: 'hash',
} as const;
