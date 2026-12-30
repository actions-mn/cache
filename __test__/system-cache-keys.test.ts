/**
 * Tests for system cache key builders
 */

import { afterEach, describe, expect, it } from 'vitest';
import {
  buildContentKey,
  buildRestoreKeys,
  buildRestorePrimaryKey,
  buildSystemCacheKeyPrefix,
} from '../src/system-cache-keys';

const originalRunId = process.env.GITHUB_RUN_ID;
const originalRunAttempt = process.env.GITHUB_RUN_ATTEMPT;

describe('system-cache-keys', () => {
  afterEach(() => {
    if (originalRunId === undefined) delete process.env.GITHUB_RUN_ID;
    else process.env.GITHUB_RUN_ID = originalRunId;
    if (originalRunAttempt === undefined) delete process.env.GITHUB_RUN_ATTEMPT;
    else process.env.GITHUB_RUN_ATTEMPT = originalRunAttempt;
  });

  it('scopes prefixes by version, OS and architecture', () => {
    expect(buildSystemCacheKeyPrefix('metanorma-home', 'linux', 'x64')).toBe(
      'metanorma-home-v2-linux-x64'
    );
    expect(buildSystemCacheKeyPrefix('metanorma-home', 'darwin', 'arm64')).toBe(
      'metanorma-home-v2-darwin-arm64'
    );
  });

  it('builds a run-scoped primary key', () => {
    process.env.GITHUB_RUN_ID = '999';
    process.env.GITHUB_RUN_ATTEMPT = '2';

    expect(buildRestorePrimaryKey('metanorma-home-v2-linux-x64')).toBe(
      'metanorma-home-v2-linux-x64-999-2'
    );
  });

  it('keeps the legacy key as a restore fallback', () => {
    expect(
      buildRestoreKeys('metanorma-home-v2-linux-x64', 'metanorma-home')
    ).toEqual(['metanorma-home-v2-linux-x64-', 'metanorma-home']);
  });

  it('builds a content-addressed save key', () => {
    expect(buildContentKey('metanorma-home-v2-linux-x64', 'abcdef')).toBe(
      'metanorma-home-v2-linux-x64-abcdef'
    );
  });
});
