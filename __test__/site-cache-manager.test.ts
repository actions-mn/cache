/**
 * Tests for the site cache manager (main step).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { restoreCache } from '@actions/cache';
import { saveState, setOutput } from '@actions/core';
import { cacheSiteOutput } from '../src/site-cache-manager';
import type { ICacheSettings } from '../src/cache-settings';

vi.mock('@actions/cache', () => ({
  restoreCache: vi.fn(),
  saveCache: vi.fn(),
  ReserveCacheError: class ReserveCacheError extends Error {},
}));

vi.mock('@actions/core', () => ({
  debug: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
  setOutput: vi.fn(),
  startGroup: vi.fn(),
  endGroup: vi.fn(),
  saveState: vi.fn(),
  getState: vi.fn(),
}));

const mockRestoreCache = vi.mocked(restoreCache);
const mockSaveState = vi.mocked(saveState);
const mockSetOutput = vi.mocked(setOutput);

describe('cacheSiteOutput', () => {
  let root: string;
  let manifestPath: string;
  let sitePath: string;
  const originalWorkspace = process.env.GITHUB_WORKSPACE;

  const writeProject = (): void => {
    fs.mkdirSync(path.join(root, 'documents'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'metanorma.yml'),
      'metanorma:\n  source:\n    files:\n      - documents/index.adoc\n'
    );
    fs.writeFileSync(path.join(root, 'documents', 'index.adoc'), '= Hello\n');
    sitePath = path.join(root, '_site');
    fs.mkdirSync(sitePath, { recursive: true });
    fs.writeFileSync(path.join(sitePath, 'index.html'), '<html/>');
  };

  const settings = (
    overrides: Partial<ICacheSettings> = {}
  ): ICacheSettings => ({
    cacheSiteForManifest: manifestPath,
    extraInput: '',
    cacheSitePath: sitePath,
    restorePrevious: false,
    toolchainVersion: '',
    ...overrides,
  });

  const outputFor = (name: string): string | undefined => {
    const call = mockSetOutput.mock.calls.find(([key]) => key === name);
    return call ? String(call[1]) : undefined;
  };

  const savedState = (): {
    version: number;
    cacheKey: string;
    cacheSitePath: string;
    exactHit: boolean;
    restoredKey?: string;
  } => {
    const call = mockSaveState.mock.calls.find(
      ([name]) => name === 'site_cache_state'
    );
    expect(call).toBeDefined();
    return JSON.parse(String(call?.[1]));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    root = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), 'site-cache-manager-'))
    );
    manifestPath = path.join(root, 'metanorma.yml');
    process.env.GITHUB_WORKSPACE = root;
    writeProject();
    mockRestoreCache.mockResolvedValue(undefined);
  });

  afterEach(() => {
    if (originalWorkspace === undefined) {
      delete process.env.GITHUB_WORKSPACE;
    } else {
      process.env.GITHUB_WORKSPACE = originalWorkspace;
    }
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('restores the scoped exact key and records state for the post step', async () => {
    const hit = await cacheSiteOutput(settings());

    expect(hit).toBe(false);
    expect(mockRestoreCache).toHaveBeenCalledTimes(1);
    const [paths, key, restoreKeys] = mockRestoreCache.mock.calls[0];
    expect(paths).toEqual([sitePath]);
    expect(String(key)).toMatch(
      /^metanorma-site-cache-v2-[a-z0-9]+-[a-z0-9]+-[0-9a-f]{64}$/
    );
    expect(restoreKeys).toBeUndefined();

    expect(outputFor('cache-site-cache-hit')).toBe('false');
    expect(outputFor('cache-site-cache-key')).toBe(String(key));
    expect(outputFor('cache-site-matched-key')).toBe('');
    expect(outputFor('hash')).toMatch(/^[0-9a-f]{64}$/);

    const state = savedState();
    expect(state.version).toBe(1);
    expect(state.cacheKey).toBe(String(key));
    expect(state.cacheSitePath).toBe(sitePath);
    expect(state.exactHit).toBe(false);
    expect(state.restoredKey).toBeUndefined();
  });

  it('reports an exact hit and skips saving via the post state', async () => {
    let expectedKey = '';
    mockRestoreCache.mockImplementation(async (_paths, key) => {
      expectedKey = String(key);
      return expectedKey;
    });

    const hit = await cacheSiteOutput(settings());

    expect(hit).toBe(true);
    expect(outputFor('cache-site-cache-hit')).toBe('true');
    expect(outputFor('cache-site-cache-key')).toBe(expectedKey);
    expect(outputFor('cache-site-matched-key')).toBe(expectedKey);
    const state = savedState();
    expect(state.exactHit).toBe(true);
    expect(state.restoredKey).toBe(expectedKey);
  });

  it('passes a scoped restore-key prefix only when restore-previous is enabled', async () => {
    let previousKey = '';
    mockRestoreCache.mockImplementation(async (_paths, _key, restoreKeys) => {
      previousKey = String(restoreKeys?.[0] ?? '') + 'previous';
      return previousKey;
    });

    const hit = await cacheSiteOutput(settings({ restorePrevious: true }));

    expect(hit).toBe(false);
    const [, key, restoreKeys] = mockRestoreCache.mock.calls[0];
    expect(String(key).split('-').slice(0, 4).join('-')).toBe(
      'metanorma-site-cache-v2'
    );
    expect(restoreKeys).toEqual([
      `${String(key).replace(/-[0-9a-f]{64}$/, '')}-`,
    ]);
    expect(outputFor('cache-site-matched-key')).toBe(previousKey);
    expect(savedState().exactHit).toBe(false);
  });

  it('mixes the toolchain version into the key scope', async () => {
    await cacheSiteOutput(settings({ toolchainVersion: '1.19.6' }));

    const [, key, restoreKeys] = mockRestoreCache.mock.calls[0];
    expect(String(key)).toMatch(
      /^metanorma-site-cache-v2-[a-z0-9]+-[a-z0-9]+-1\.19\.6-[0-9a-f]{64}$/
    );
    expect(restoreKeys).toBeUndefined();
  });

  it('resolves relative cache-site-path against the working directory', async () => {
    const originalCwd = process.cwd();
    process.chdir(root);
    try {
      await cacheSiteOutput(settings({ cacheSitePath: '_site' }));
    } finally {
      process.chdir(originalCwd);
    }

    expect(mockRestoreCache.mock.calls[0][0]).toEqual([sitePath]);
    expect(savedState().cacheSitePath).toBe(sitePath);
  });
});
