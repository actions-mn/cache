/**
 * Site cache manager for metanorma site output.
 *
 * The main step restores the exact site cache for the current input hash (or,
 * when enabled, the most recent previous cache for incremental builds) and
 * records the resolved key and path via saveState(). The post step saves the
 * site output under the exact key after the build has populated it, unless
 * the exact cache was already restored.
 */

import { restoreCache, saveCache } from '@actions/cache';
import {
  debug,
  info,
  warning,
  error,
  setOutput,
  startGroup,
  endGroup,
  saveState,
  getState,
} from '@actions/core';
import * as fs from 'fs';
import * as path from 'path';
import { Outputs, SITE_CACHE_STATE_NAME } from './constants.js';
import type { ICacheSettings } from './cache-settings.js';
import {
  parseManifest,
  getSourceFiles,
  getManifestDir,
} from './manifest-parser.js';
import { generateHashPatterns, generateHash } from './file-hash-generator.js';
import {
  buildSiteCacheKey,
  buildSiteCacheKeyPrefix,
  buildSiteCacheRestoreKeys,
} from './site-cache-keys.js';

export interface ISiteCacheState {
  readonly version: 1;
  readonly cacheKey: string;
  readonly cacheSitePath: string;
  readonly exactHit: boolean;
  readonly restoredKey?: string;
}

function resolveSiteCachePath(cacheSitePath: string): string {
  return path.resolve(cacheSitePath);
}

/**
 * Cache site output directory
 *
 * @param settings - Cache settings from action inputs
 * @returns Cache hit status (true on an exact hit)
 */
export async function cacheSiteOutput(
  settings: ICacheSettings
): Promise<boolean> {
  startGroup('Cache site output');

  const {
    cacheSiteForManifest,
    extraInput,
    cacheSitePath,
    restorePrevious,
    toolchainVersion,
  } = settings;
  const resolvedSitePath = resolveSiteCachePath(cacheSitePath);

  try {
    // Parse manifest
    const manifest = parseManifest(cacheSiteForManifest);
    const sourceFiles = getSourceFiles(manifest);
    const manifestDir = getManifestDir(cacheSiteForManifest);

    info(`Manifest path: ${cacheSiteForManifest}`);
    info(`Source files: ${sourceFiles.join(', ')}`);
    info(`Manifest directory: ${manifestDir}`);
    info(`Site cache path: ${resolvedSitePath}`);

    // Generate hash patterns
    const hashPatterns = generateHashPatterns(
      cacheSiteForManifest,
      manifest,
      extraInput
    );

    // Generate hash from files
    const inputHash = await generateHash(hashPatterns);

    if (!inputHash) {
      warning('No hash generated, skipping site cache');
      setOutput(Outputs.CACHE_SITE_CACHE_HIT, 'false');
      setOutput(Outputs.CACHE_SITE_CACHE_KEY, '');
      setOutput(Outputs.CACHE_SITE_MATCHED_KEY, '');
      endGroup();
      return false;
    }

    // Set hash output
    setOutput(Outputs.HASH, inputHash);

    // Generate scoped cache key
    const prefix = buildSiteCacheKeyPrefix({ toolchainVersion });
    const cacheKey = buildSiteCacheKey(prefix, inputHash);
    const restoreKeys = restorePrevious
      ? buildSiteCacheRestoreKeys(prefix)
      : undefined;

    info(`Site cache key: ${cacheKey}`);

    // Restore cache
    const restoredKey = await restoreCache(
      [resolvedSitePath],
      cacheKey,
      restoreKeys
    );

    let cacheHit = false;
    if (restoredKey) {
      info(`Site cache restored from key: ${restoredKey}`);
      cacheHit = restoredKey === cacheKey;
      if (!cacheHit) {
        info(
          `Site cache exact key miss; restored previous key: ${restoredKey}`
        );
      }
    } else {
      info('Site cache not found');
    }

    // Set outputs
    setOutput(Outputs.CACHE_SITE_CACHE_HIT, String(cacheHit));
    setOutput(Outputs.CACHE_SITE_CACHE_KEY, cacheKey);
    setOutput(Outputs.CACHE_SITE_MATCHED_KEY, restoredKey ?? '');

    // Record state for the post step so the site output can be saved after
    // the build has populated it. An exact hit needs no save.
    const state: ISiteCacheState = {
      version: 1,
      cacheKey,
      cacheSitePath: resolvedSitePath,
      exactHit: cacheHit,
      restoredKey,
    };
    saveState(SITE_CACHE_STATE_NAME, JSON.stringify(state));
    debug(`Recorded site cache state for key ${cacheKey}`);

    endGroup();
    return cacheHit;
  } catch (err) {
    error(`Site cache failed: ${(err as any)?.message ?? err}`);
    endGroup();
    throw err;
  }
}

function parseSiteCacheState(rawState: string): ISiteCacheState | undefined {
  try {
    const parsed = JSON.parse(rawState) as ISiteCacheState;
    if (
      !parsed ||
      parsed.version !== 1 ||
      typeof parsed.cacheKey !== 'string' ||
      typeof parsed.cacheSitePath !== 'string'
    ) {
      warning('Ignoring site cache state with unexpected shape');
      return undefined;
    }
    return parsed;
  } catch (error) {
    warning(
      `Failed to parse site cache state: ${(error as any)?.message ?? error}`
    );
    return undefined;
  }
}

/**
 * Post-entrypoint: save the site output under the exact key computed by the
 * main step unless that exact cache was already a hit.
 */
export async function saveSiteOutput(): Promise<void> {
  const rawState = getState(SITE_CACHE_STATE_NAME);
  if (!rawState) {
    info('No site cache state found; skipping site cache save');
    return;
  }

  const state = parseSiteCacheState(rawState);
  if (!state) {
    return;
  }

  if (state.exactHit) {
    info(`Site cache was an exact hit (${state.cacheKey}); skipping save`);
    return;
  }

  startGroup('Save site cache');
  try {
    if (!fs.existsSync(state.cacheSitePath)) {
      info(
        `Site output path ${state.cacheSitePath} does not exist after the build; skipping save`
      );
      endGroup();
      return;
    }

    info(`Saving site cache with key: ${state.cacheKey}`);
    const cacheId = await saveCache([state.cacheSitePath], state.cacheKey);
    if (cacheId === -1) {
      info('Site cache was not saved (already exists or upload failed)');
    } else {
      info('Site cache saved');
    }
  } catch (saveError) {
    warning(
      `Site cache save failed: ${(saveError as any)?.message ?? saveError}`
    );
  }
  endGroup();
}
