/**
 * Tests for system-cache-manager
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheSystemAssets } from '../src/system-cache-manager';
import { SYSTEM_CACHE_GROUPS } from '../src/constants';
import { restoreCache } from '@actions/cache';
import { info, saveState, warning } from '@actions/core';
import * as fs from 'fs';

// Mock @actions/cache
vi.mock('@actions/cache', () => ({
  restoreCache: vi.fn(),
  saveCache: vi.fn(),
}));

// Mock @actions/core
vi.mock('@actions/core', () => ({
  debug: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
  startGroup: vi.fn(),
  endGroup: vi.fn(),
  saveState: vi.fn(),
  getState: vi.fn(),
}));

// Mock fs module
vi.mock('fs', () => ({
  existsSync: vi.fn(),
  statSync: vi.fn(),
  accessSync: vi.fn(),
  constants: { R_OK: 4, W_OK: 2, X_OK: 1 },
}));

const mockRestoreCache = vi.mocked(restoreCache);
const mockInfo = vi.mocked(info);
const mockWarning = vi.mocked(warning);
const mockSaveState = vi.mocked(saveState);
const mockExistsSync = vi.mocked(fs.existsSync);
const mockStatSync = vi.mocked(fs.statSync);
const mockAccessSync = vi.mocked(fs.accessSync);

const originalHome = process.env.HOME;
const originalUserProfile = process.env.USERPROFILE;
const originalRunId = process.env.GITHUB_RUN_ID;
const originalRunAttempt = process.env.GITHUB_RUN_ATTEMPT;

function installHome(home: string): void {
  process.env.HOME = home;
  delete process.env.USERPROFILE;
  process.env.GITHUB_RUN_ID = '12345';
  process.env.GITHUB_RUN_ATTEMPT = '1';
}

function denyDirectoryAccess(): void {
  mockStatSync.mockImplementation(() => {
    throw new Error('EACCES');
  });
  mockAccessSync.mockImplementation(() => {
    throw new Error('EACCES');
  });
}

function allowDirectoryAccess(directory: string): void {
  mockStatSync.mockImplementation((candidate) => {
    if (String(candidate) === directory) {
      return { isDirectory: () => true } as fs.Stats;
    }
    throw new Error('EACCES');
  });
  mockAccessSync.mockImplementation((candidate) => {
    if (String(candidate) !== directory) {
      throw new Error('EACCES');
    }
  });
}

function restoreCallsFor(groupKey: string) {
  return mockRestoreCache.mock.calls.filter((call) =>
    String(call[1]).startsWith(`${groupKey}-v2-`)
  );
}

function savedState(): {
  version: number;
  groups: Array<{
    groupName: string;
    groupKey: string;
    prefix: string;
    paths: Array<{ configPath: string; expandedPath: string }>;
    restoredKey?: string;
  }>;
} {
  expect(mockSaveState).toHaveBeenCalledTimes(1);
  const [stateName, value] = mockSaveState.mock.calls[0];
  expect(stateName).toBe('system_cache_state');
  return JSON.parse(String(value));
}

describe('system-cache-manager', () => {
  let getuidSpy: ReturnType<typeof vi.spyOn> | undefined;

  beforeEach(() => {
    vi.clearAllMocks();
    installHome('/home/runner');
    denyDirectoryAccess();
    mockExistsSync.mockReturnValue(false);
    mockRestoreCache.mockResolvedValue(undefined);
    if (typeof process.getuid === 'function') {
      getuidSpy = vi.spyOn(process, 'getuid').mockReturnValue(501);
    }
  });

  afterEach(() => {
    getuidSpy?.mockRestore();
    getuidSpy = undefined;
    if (originalHome === undefined) delete process.env.HOME;
    else process.env.HOME = originalHome;
    if (originalUserProfile === undefined) delete process.env.USERPROFILE;
    else process.env.USERPROFILE = originalUserProfile;
    if (originalRunId === undefined) delete process.env.GITHUB_RUN_ID;
    else process.env.GITHUB_RUN_ID = originalRunId;
    if (originalRunAttempt === undefined) delete process.env.GITHUB_RUN_ATTEMPT;
    else process.env.GITHUB_RUN_ATTEMPT = originalRunAttempt;
  });

  describe('cacheSystemAssets', () => {
    it('should restore home paths on a fresh runner even when they do not exist', async () => {
      mockExistsSync.mockReturnValue(false);

      await cacheSystemAssets();

      expect(mockRestoreCache).toHaveBeenCalledTimes(4);

      const platform = process.platform;
      const arch = process.arch;

      const metanormaCall = restoreCallsFor('metanorma-home')[0];
      expect(metanormaCall).toEqual([
        ['/home/runner/.metanorma'],
        `metanorma-home-v2-${platform}-${arch}-12345-1`,
        [`metanorma-home-v2-${platform}-${arch}-`, 'metanorma-home'],
      ]);

      const relatonCall = restoreCallsFor('metanorma-relaton')[0];
      expect(relatonCall).toEqual([
        ['/home/runner/.relaton'],
        `metanorma-relaton-v2-${platform}-${arch}-12345-1`,
        [`metanorma-relaton-v2-${platform}-${arch}-`, 'metanorma-relaton'],
      ]);

      const fontistCall = restoreCallsFor('metanorma-fontist')[0];
      expect(fontistCall).toEqual([
        ['/home/runner/.fontist'],
        `metanorma-fontist-v2-${platform}-${arch}-12345-1`,
        [`metanorma-fontist-v2-${platform}-${arch}-`, 'metanorma-fontist'],
      ]);

      const workgroupCall = restoreCallsFor(
        'metanorma-ietf-workgroup-cache'
      )[0];
      expect(workgroupCall).toEqual([
        ['/home/runner/.metanorma-ietf-workgroup-cache.json'],
        `metanorma-ietf-workgroup-cache-v2-${platform}-${arch}-12345-1`,
        [
          `metanorma-ietf-workgroup-cache-v2-${platform}-${arch}-`,
          'metanorma-ietf-workgroup-cache',
        ],
      ]);

      for (const call of mockRestoreCache.mock.calls) {
        const paths = call[0] as string[];
        expect(paths.some((candidate) => candidate.startsWith('/root'))).toBe(
          false
        );
        expect(paths).not.toContain('/config/fonts');
      }
    });

    it('should save per-group state for the post step', async () => {
      await cacheSystemAssets();

      const state = savedState();
      expect(state.version).toBe(1);
      expect(state.groups).toHaveLength(4);
      expect(state.groups.map((group) => group.groupName)).toEqual([
        'metanorma',
        'relaton',
        'fontist',
        'ietf-workgroup',
      ]);

      const metanorma = state.groups[0];
      expect(metanorma.prefix).toBe(
        `metanorma-home-v2-${process.platform}-${process.arch}`
      );
      expect(metanorma.paths).toEqual([
        {
          configPath: '~/.metanorma',
          expandedPath: '/home/runner/.metanorma',
        },
      ]);
      expect(metanorma.restoredKey).toBeUndefined();
    });

    it('should include /root paths when HOME is /root and deduplicate them', async () => {
      installHome('/root');

      await cacheSystemAssets();

      expect(mockRestoreCache).toHaveBeenCalledTimes(4);

      const metanormaPaths = restoreCallsFor(
        'metanorma-home'
      )[0][0] as string[];
      expect(metanormaPaths).toEqual(['/root/.metanorma']);

      const fontistPaths = restoreCallsFor(
        'metanorma-fontist'
      )[0][0] as string[];
      expect(fontistPaths).toEqual(['/root/.fontist', '/config/fonts']);

      const workgroupPaths = restoreCallsFor(
        'metanorma-ietf-workgroup-cache'
      )[0][0] as string[];
      expect(workgroupPaths).toEqual([
        '/root/.metanorma-ietf-workgroup-cache.json',
      ]);
    });

    it('should include /config/fonts when its parent directory is accessible', async () => {
      allowDirectoryAccess('/config');

      await cacheSystemAssets();

      const fontistPaths = restoreCallsFor(
        'metanorma-fontist'
      )[0][0] as string[];
      expect(fontistPaths).toEqual(['/home/runner/.fontist', '/config/fonts']);

      const metanormaPaths = restoreCallsFor(
        'metanorma-home'
      )[0][0] as string[];
      expect(metanormaPaths).toEqual(['/home/runner/.metanorma']);
    });

    it.skipIf(typeof process.getuid !== 'function')(
      'should include /root paths when running as root',
      async () => {
        getuidSpy?.mockReturnValue(0);

        await cacheSystemAssets();

        const metanormaPaths = restoreCallsFor(
          'metanorma-home'
        )[0][0] as string[];
        expect(metanormaPaths).toEqual([
          '/home/runner/.metanorma',
          '/root/.metanorma',
        ]);

        const fontistPaths = restoreCallsFor(
          'metanorma-fontist'
        )[0][0] as string[];
        expect(fontistPaths).toEqual([
          '/home/runner/.fontist',
          '/config/fonts',
          '/root/.fontist',
        ]);
      }
    );

    it('should record the restored key and log it', async () => {
      mockRestoreCache.mockImplementation(async (_paths, primaryKey) =>
        String(primaryKey).replace(/-12345-1$/, '-abcdef')
      );

      await cacheSystemAssets();

      expect(mockInfo).toHaveBeenCalledWith(
        expect.stringContaining('cache restored from key')
      );

      const state = savedState();
      expect(state.groups[0].restoredKey).toBe(
        `metanorma-home-v2-${process.platform}-${process.arch}-abcdef`
      );
    });

    it('should handle cache miss (undefined return from restoreCache)', async () => {
      mockRestoreCache.mockResolvedValue(undefined);

      await cacheSystemAssets();

      expect(mockInfo).toHaveBeenCalledWith(
        expect.stringContaining('cache not found')
      );
      const state = savedState();
      expect(
        state.groups.every((group) => group.restoredKey === undefined)
      ).toBe(true);
    });

    it('should handle restoreCache errors gracefully and keep going', async () => {
      mockRestoreCache.mockRejectedValue(
        new Error('Cache service responded with 500')
      );

      await expect(cacheSystemAssets()).resolves.not.toThrow();

      expect(mockWarning).toHaveBeenCalledWith(
        expect.stringContaining('cache restore failed')
      );
      expect(mockRestoreCache).toHaveBeenCalledTimes(4);
      expect(savedState().groups).toHaveLength(4);
    });

    it('should skip restore when no accessible paths can be selected', async () => {
      process.env.HOME = '';
      process.env.USERPROFILE = '';

      await cacheSystemAssets();

      expect(mockRestoreCache).not.toHaveBeenCalled();
      expect(mockInfo).toHaveBeenCalledWith(
        expect.stringContaining('No accessible metanorma paths found')
      );
      const state = savedState();
      expect(state.groups.every((group) => group.paths.length === 0)).toBe(
        true
      );
    });
  });

  describe('cache group constants', () => {
    it('should have correct cache keys matching v1', () => {
      expect(SYSTEM_CACHE_GROUPS.metanorma.key).toBe('metanorma-home');
      expect(SYSTEM_CACHE_GROUPS.relaton.key).toBe('metanorma-relaton');
      expect(SYSTEM_CACHE_GROUPS.fontist.key).toBe('metanorma-fontist');
      expect(SYSTEM_CACHE_GROUPS.workgroup.key).toBe(
        'metanorma-ietf-workgroup-cache'
      );
    });

    it('should have correct paths for each cache group', () => {
      expect(SYSTEM_CACHE_GROUPS.metanorma.paths).toEqual([
        '~/.metanorma',
        '/root/.metanorma',
      ]);

      expect(SYSTEM_CACHE_GROUPS.relaton.paths).toEqual([
        '~/.relaton',
        '/root/.relaton',
      ]);

      expect(SYSTEM_CACHE_GROUPS.fontist.paths).toEqual([
        '~/.fontist',
        '/config/fonts',
        '/root/.fontist',
      ]);

      expect(SYSTEM_CACHE_GROUPS.workgroup.paths).toEqual([
        '~/.metanorma-ietf-workgroup-cache.json',
        '/root/.metanorma-ietf-workgroup-cache.json',
      ]);
    });
  });
});
