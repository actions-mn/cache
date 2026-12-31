/**
 * Tests for site cache key builders
 */

import { describe, expect, it } from 'vitest';
import {
  buildSiteCacheKey,
  buildSiteCacheKeyPrefix,
  buildSiteCacheRestoreKeys,
  sanitizeKeySegment,
} from '../src/site-cache-keys';

describe('site-cache-keys', () => {
  it('scopes site cache prefixes by version, OS and architecture', () => {
    expect(buildSiteCacheKeyPrefix({ platform: 'linux', arch: 'x64' })).toBe(
      'metanorma-site-cache-v2-linux-x64'
    );
    expect(buildSiteCacheKeyPrefix({ platform: 'darwin', arch: 'arm64' })).toBe(
      'metanorma-site-cache-v2-darwin-arm64'
    );
    expect(buildSiteCacheKeyPrefix({ platform: 'win32', arch: 'x64' })).toBe(
      'metanorma-site-cache-v2-win32-x64'
    );
  });

  it('mixes the toolchain version into the prefix when provided', () => {
    expect(
      buildSiteCacheKeyPrefix({
        platform: 'linux',
        arch: 'x64',
        toolchainVersion: '1.19.6',
      })
    ).toBe('metanorma-site-cache-v2-linux-x64-1.19.6');
  });

  it('sanitizes key segments and falls back to unknown', () => {
    expect(sanitizeKeySegment(' 1.2.3+meta ')).toBe('1.2.3+meta');
    expect(sanitizeKeySegment('a b,c/d')).toBe('a-b-c-d');
    expect(sanitizeKeySegment('')).toBe('');
    expect(
      buildSiteCacheKeyPrefix({
        platform: 'linux',
        arch: 'x64',
        toolchainVersion: '   ',
      })
    ).toBe('metanorma-site-cache-v2-linux-x64');
  });

  it('builds the exact key and scoped restore key', () => {
    const prefix = 'metanorma-site-cache-v2-linux-x64';
    expect(buildSiteCacheKey(prefix, 'abcdef')).toBe(`${prefix}-abcdef`);
    expect(buildSiteCacheRestoreKeys(prefix)).toEqual([`${prefix}-`]);
  });
});
