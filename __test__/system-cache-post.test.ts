/**
 * Tests for the post-step system cache saving
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { saveCache } from '@actions/cache';
import { getState, info, warning } from '@actions/core';
import {
  saveSystemCaches,
  type ISystemCacheState,
} from '../src/system-cache-manager';

vi.mock('@actions/cache', () => ({
  restoreCache: vi.fn(),
  saveCache: vi.fn(),
}));

vi.mock('@actions/core', () => ({
  debug: vi.fn(),
  info: vi.fn(),
  warning: vi.fn(),
  startGroup: vi.fn(),
  endGroup: vi.fn(),
  saveState: vi.fn(),
  getState: vi.fn(),
}));

const mockSaveCache = vi.mocked(saveCache);
const mockGetState = vi.mocked(getState);
const mockInfo = vi.mocked(info);
const mockWarning = vi.mocked(warning);

function stateFor(groups: ISystemCacheState['groups']): ISystemCacheState {
  return { version: 1, groups };
}

describe('saveSystemCaches', () => {
  let root: string;
  let metanormaDirectory: string;
  let groupState: ISystemCacheState['groups'][number];

  beforeEach(() => {
    vi.clearAllMocks();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'post-system-cache-'));
    metanormaDirectory = path.join(root, '.metanorma');
    fs.mkdirSync(metanormaDirectory, { recursive: true });
    fs.writeFileSync(path.join(metanormaDirectory, 'config.json'), 'v1');
    groupState = {
      groupName: 'metanorma',
      groupKey: 'metanorma-home',
      prefix: `metanorma-home-v3-${process.platform}-${process.arch}`,
      paths: [
        {
          configPath: '~/.metanorma',
          expandedPath: metanormaDirectory,
        },
      ],
    };
    mockSaveCache.mockResolvedValue(1);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('does nothing when no state was saved by the main step', async () => {
    mockGetState.mockReturnValue('');

    await saveSystemCaches();

    expect(mockSaveCache).not.toHaveBeenCalled();
    expect(mockInfo).toHaveBeenCalledWith(
      expect.stringContaining('No system cache state found')
    );
  });

  it('saves an existing group under a content-addressed OS/arch key', async () => {
    mockGetState.mockReturnValue(JSON.stringify(stateFor([{ ...groupState }])));

    await saveSystemCaches();

    expect(mockGetState).toHaveBeenCalledWith('system_cache_state');
    expect(mockSaveCache).toHaveBeenCalledTimes(1);
    const [paths, key] = mockSaveCache.mock.calls[0];
    expect(paths).toEqual([metanormaDirectory]);
    const expectedPrefix = `metanorma-home-v3-${process.platform}-${process.arch}-`;
    expect(String(key).startsWith(expectedPrefix)).toBe(true);
    expect(String(key).slice(expectedPrefix.length)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('skips saving when the restored key already matches the target key', async () => {
    mockGetState.mockReturnValue(JSON.stringify(stateFor([{ ...groupState }])));

    await saveSystemCaches();
    const targetKey = mockSaveCache.mock.calls[0][1];
    vi.clearAllMocks();
    mockSaveCache.mockResolvedValue(1);
    mockGetState.mockReturnValue(
      JSON.stringify(
        stateFor([{ ...groupState, restoredKey: String(targetKey) }])
      )
    );

    await saveSystemCaches();

    expect(mockSaveCache).not.toHaveBeenCalled();
    expect(mockInfo).toHaveBeenCalledWith(
      expect.stringContaining('already up to date')
    );
  });

  it('skips groups whose paths do not exist after the build', async () => {
    const missing = path.join(root, '.missing');
    mockGetState.mockReturnValue(
      JSON.stringify(
        stateFor([
          {
            ...groupState,
            paths: [{ configPath: '~/.metanorma', expandedPath: missing }],
          },
        ])
      )
    );

    await saveSystemCaches();

    expect(mockSaveCache).not.toHaveBeenCalled();
    expect(mockInfo).toHaveBeenCalledWith(
      expect.stringContaining('skipping save')
    );
  });

  it('passes the full restored path list to saveCache so the cache version matches', async () => {
    const missing = path.join(root, '.config-fonts');
    const stateGroup = {
      ...groupState,
      paths: [
        ...groupState.paths,
        { configPath: '/config/fonts', expandedPath: missing },
      ],
    };
    mockGetState.mockReturnValue(JSON.stringify(stateFor([stateGroup])));

    await saveSystemCaches();

    expect(mockSaveCache).toHaveBeenCalledTimes(1);
    expect(mockSaveCache.mock.calls[0][0]).toEqual([
      metanormaDirectory,
      missing,
    ]);
  });

  it('saves groups independently', async () => {
    const relatonDirectory = path.join(root, '.relaton');
    fs.mkdirSync(relatonDirectory, { recursive: true });
    fs.writeFileSync(path.join(relatonDirectory, 'data.json'), 'relaton');
    mockGetState.mockReturnValue(
      JSON.stringify(
        stateFor([
          {
            ...groupState,
            paths: [
              {
                configPath: '~/.metanorma',
                expandedPath: path.join(root, 'missing'),
              },
            ],
          },
          {
            groupName: 'relaton',
            groupKey: 'metanorma-relaton',
            prefix: `metanorma-relaton-v3-${process.platform}-${process.arch}`,
            paths: [
              { configPath: '~/.relaton', expandedPath: relatonDirectory },
            ],
          },
        ])
      )
    );

    await saveSystemCaches();

    expect(mockSaveCache).toHaveBeenCalledTimes(1);
    expect(mockSaveCache.mock.calls[0][0]).toEqual([relatonDirectory]);
    expect(String(mockSaveCache.mock.calls[0][1])).toContain(
      'metanorma-relaton-v3-'
    );
  });

  it('changes the target key when content changes', async () => {
    mockGetState.mockReturnValue(JSON.stringify(stateFor([{ ...groupState }])));

    await saveSystemCaches();
    const firstKey = mockSaveCache.mock.calls[0][1];

    fs.writeFileSync(
      path.join(metanormaDirectory, 'config.json'),
      'v3-changed'
    );
    vi.clearAllMocks();
    mockSaveCache.mockResolvedValue(1);
    mockGetState.mockReturnValue(JSON.stringify(stateFor([{ ...groupState }])));

    await saveSystemCaches();
    const secondKey = mockSaveCache.mock.calls[0][1];

    expect(secondKey).not.toBe(firstKey);
  });

  it('handles saveCache errors gracefully', async () => {
    mockGetState.mockReturnValue(JSON.stringify(stateFor([{ ...groupState }])));
    mockSaveCache.mockRejectedValue(new Error('upload failed'));

    await expect(saveSystemCaches()).resolves.not.toThrow();

    expect(mockWarning).toHaveBeenCalledWith(
      expect.stringContaining('cache save failed')
    );
  });

  it('ignores malformed state without throwing', async () => {
    mockGetState.mockReturnValue('not-json');

    await expect(saveSystemCaches()).resolves.not.toThrow();

    expect(mockSaveCache).not.toHaveBeenCalled();
    expect(mockWarning).toHaveBeenCalledWith(
      expect.stringContaining('Failed to parse system cache state')
    );
  });
});
