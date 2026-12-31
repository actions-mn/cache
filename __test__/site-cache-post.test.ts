/**
 * Tests for the post-step site cache saving
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { saveCache } from '@actions/cache';
import { getState, info, warning } from '@actions/core';
import { saveSiteOutput } from '../src/site-cache-manager';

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

const mockSaveCache = vi.mocked(saveCache);
const mockGetState = vi.mocked(getState);
const mockInfo = vi.mocked(info);
const mockWarning = vi.mocked(warning);

describe('saveSiteOutput', () => {
  let root: string;
  let sitePath: string;
  const cacheKey = `metanorma-site-cache-v2-${process.platform}-${process.arch}-${'a'.repeat(64)}`;

  const state = (
    overrides: Partial<{
      version: number;
      cacheKey: string;
      cacheSitePath: string;
      exactHit: boolean;
      restoredKey?: string;
    }> = {}
  ) => ({
    version: 1,
    cacheKey,
    cacheSitePath: sitePath,
    exactHit: false,
    ...overrides,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'post-site-cache-'));
    sitePath = path.join(root, '_site');
    fs.mkdirSync(sitePath, { recursive: true });
    fs.writeFileSync(path.join(sitePath, 'index.html'), '<html/>');
    mockSaveCache.mockResolvedValue(1);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('does nothing when no state was recorded by the main step', async () => {
    mockGetState.mockReturnValue('');

    await saveSiteOutput();

    expect(mockSaveCache).not.toHaveBeenCalled();
    expect(mockInfo).toHaveBeenCalledWith(
      expect.stringContaining('No site cache state found')
    );
  });

  it('saves the site output under the recorded exact key', async () => {
    mockGetState.mockReturnValue(JSON.stringify(state()));

    await saveSiteOutput();

    expect(mockGetState).toHaveBeenCalledWith('site_cache_state');
    expect(mockSaveCache).toHaveBeenCalledTimes(1);
    expect(mockSaveCache).toHaveBeenCalledWith([sitePath], cacheKey);
    expect(mockInfo).toHaveBeenCalledWith(
      expect.stringContaining('Site cache saved')
    );
  });

  it('skips saving on an exact cache hit', async () => {
    mockGetState.mockReturnValue(
      JSON.stringify(state({ exactHit: true, restoredKey: cacheKey }))
    );

    await saveSiteOutput();

    expect(mockSaveCache).not.toHaveBeenCalled();
    expect(mockInfo).toHaveBeenCalledWith(expect.stringContaining('exact hit'));
  });

  it('skips saving when the site output path does not exist', async () => {
    mockGetState.mockReturnValue(
      JSON.stringify(state({ cacheSitePath: path.join(root, 'missing') }))
    );

    await saveSiteOutput();

    expect(mockSaveCache).not.toHaveBeenCalled();
    expect(mockInfo).toHaveBeenCalledWith(
      expect.stringContaining('skipping save')
    );
  });

  it('saves after a previous-cache (incremental) restore', async () => {
    mockGetState.mockReturnValue(
      JSON.stringify(
        state({
          exactHit: false,
          restoredKey: `metanorma-site-cache-v2-${process.platform}-${process.arch}-${'b'.repeat(64)}`,
        })
      )
    );

    await saveSiteOutput();

    expect(mockSaveCache).toHaveBeenCalledWith([sitePath], cacheKey);
  });

  it('treats a -1 save result (already exists) as informational', async () => {
    mockGetState.mockReturnValue(JSON.stringify(state()));
    mockSaveCache.mockResolvedValue(-1);

    await saveSiteOutput();

    expect(mockInfo).toHaveBeenCalledWith(
      expect.stringContaining('was not saved')
    );
  });

  it('warns instead of failing when the upload throws', async () => {
    mockGetState.mockReturnValue(JSON.stringify(state()));
    mockSaveCache.mockRejectedValue(new Error('upload failed'));

    await expect(saveSiteOutput()).resolves.not.toThrow();

    expect(mockWarning).toHaveBeenCalledWith(
      expect.stringContaining('Site cache save failed')
    );
  });

  it('ignores malformed state without throwing', async () => {
    mockGetState.mockReturnValue('not-json');

    await expect(saveSiteOutput()).resolves.not.toThrow();

    expect(mockSaveCache).not.toHaveBeenCalled();
    expect(mockWarning).toHaveBeenCalledWith(
      expect.stringContaining('Failed to parse site cache state')
    );
  });
});
