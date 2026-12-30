/**
 * System cache manager for metanorma-related assets
 *
 * The main step restores each cache group (selecting accessible paths by
 * user/platform rather than by existence, so fresh runners restore into
 * directories that do not exist yet) and records its decisions via
 * saveState(). The post step saves each group after the build under a
 * content-fingerprinted, versioned, OS/architecture-scoped key.
 */

import { restoreCache, saveCache } from '@actions/cache';
import {
  debug,
  info,
  warning,
  startGroup,
  endGroup,
  saveState,
  getState,
} from '@actions/core';
import * as fs from 'fs';
import { SYSTEM_CACHE_GROUPS, SYSTEM_CACHE_STATE_NAME } from './constants.js';
import {
  selectAccessibleCachePaths,
  type ICachePathEntry,
} from './system-paths.js';
import { computeSystemCacheFingerprint } from './system-cache-fingerprint.js';
import {
  buildContentKey,
  buildRestoreKeys,
  buildRestorePrimaryKey,
  buildSystemCacheKeyPrefix,
} from './system-cache-keys.js';

export interface ISystemCacheGroupState {
  readonly groupName: string;
  readonly groupKey: string;
  readonly prefix: string;
  readonly paths: ICachePathEntry[];
  restoredKey?: string;
}

export interface ISystemCacheState {
  readonly version: 1;
  readonly groups: ISystemCacheGroupState[];
}

interface ISystemCacheGroupDefinition {
  readonly name: string;
  readonly key: string;
  readonly paths: readonly string[];
}

const SYSTEM_CACHE_GROUP_DEFINITIONS: readonly ISystemCacheGroupDefinition[] = [
  {
    name: 'metanorma',
    key: SYSTEM_CACHE_GROUPS.metanorma.key,
    paths: SYSTEM_CACHE_GROUPS.metanorma.paths,
  },
  {
    name: 'relaton',
    key: SYSTEM_CACHE_GROUPS.relaton.key,
    paths: SYSTEM_CACHE_GROUPS.relaton.paths,
  },
  {
    name: 'fontist',
    key: SYSTEM_CACHE_GROUPS.fontist.key,
    paths: SYSTEM_CACHE_GROUPS.fontist.paths,
  },
  {
    name: 'ietf-workgroup',
    key: SYSTEM_CACHE_GROUPS.workgroup.key,
    paths: SYSTEM_CACHE_GROUPS.workgroup.paths,
  },
];

/**
 * Restore cache for a single cache group
 *
 * @param definition - Cache group definition
 * @returns The recorded state for the post step
 */
async function restoreCacheGroup(
  definition: ISystemCacheGroupDefinition
): Promise<ISystemCacheGroupState> {
  const { name: groupName, key: legacyKey, paths } = definition;
  startGroup(`Restore ${groupName} cache`);

  const prefix = buildSystemCacheKeyPrefix(legacyKey);
  const selectedPaths = selectAccessibleCachePaths(paths);
  const groupState: ISystemCacheGroupState = {
    groupName,
    groupKey: legacyKey,
    prefix,
    paths: selectedPaths,
  };

  try {
    if (selectedPaths.length === 0) {
      info(`No accessible ${groupName} paths found to restore`);
    } else {
      const expandedPaths = selectedPaths.map((entry) => entry.expandedPath);
      const primaryKey = buildRestorePrimaryKey(prefix);
      const restoreKeys = buildRestoreKeys(prefix, legacyKey);

      debug(
        `Attempting to restore ${groupName} cache to paths: ${expandedPaths.join(', ')}`
      );
      debug(
        `Cache keys for ${groupName}: primary=${primaryKey}, restore=${restoreKeys.join(', ')}`
      );

      const restoredKey = await restoreCache(
        expandedPaths,
        primaryKey,
        restoreKeys
      );

      if (restoredKey) {
        groupState.restoredKey = restoredKey;
        info(`${groupName} cache restored from key: ${restoredKey}`);
      } else {
        info(`${groupName} cache not found (first run or cache expired)`);
      }
    }
  } catch (error) {
    warning(
      `${groupName} cache restore failed: ${(error as any)?.message ?? error}`
    );
  }

  endGroup();
  return groupState;
}

/**
 * Cache system assets (metanorma, fontist, relaton, ietf workgroup).
 *
 * Restores each cache group and saves the per-group state (selected paths,
 * key prefix, restored key) so the post entrypoint can save updated caches
 * after the build finishes.
 */
export async function cacheSystemAssets(): Promise<void> {
  startGroup('Cache system assets');

  const state: ISystemCacheState = { version: 1, groups: [] };
  for (const definition of SYSTEM_CACHE_GROUP_DEFINITIONS) {
    state.groups.push(await restoreCacheGroup(definition));
  }

  saveState(SYSTEM_CACHE_STATE_NAME, JSON.stringify(state));
  info('System cache restore operations completed');
  endGroup();
}

function parseSystemCacheState(
  rawState: string
): ISystemCacheState | undefined {
  try {
    const parsed = JSON.parse(rawState) as ISystemCacheState;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.groups)) {
      warning('Ignoring system cache state with unexpected shape');
      return undefined;
    }
    return parsed;
  } catch (error) {
    warning(
      `Failed to parse system cache state: ${(error as any)?.message ?? error}`
    );
    return undefined;
  }
}

/**
 * Save one cache group from the post step.
 *
 * The same path list recorded by the main step is passed to saveCache (even
 * if some entries do not exist) because @actions/cache derives the cache
 * version from the path list; filtering by existence here would make the
 * saved cache version differ from the restore version.
 */
async function saveCacheGroup(group: ISystemCacheGroupState): Promise<void> {
  startGroup(`Save ${group.groupName} cache`);

  try {
    const existingPaths = group.paths.filter((entry) =>
      fs.existsSync(entry.expandedPath)
    );
    if (existingPaths.length === 0) {
      info(`No ${group.groupName} paths exist after the build; skipping save`);
      endGroup();
      return;
    }

    const fingerprint = computeSystemCacheFingerprint(group.paths);
    if (!fingerprint) {
      info(`Could not fingerprint ${group.groupName} paths; skipping save`);
      endGroup();
      return;
    }

    const targetKey = buildContentKey(group.prefix, fingerprint);
    if (group.restoredKey === targetKey) {
      info(
        `${group.groupName} cache is already up to date (${targetKey}); skipping save`
      );
      endGroup();
      return;
    }

    const savePaths = group.paths.map((entry) => entry.expandedPath);
    info(`Saving ${group.groupName} cache with key: ${targetKey}`);

    const cacheId = await saveCache(savePaths, targetKey);
    if (cacheId === -1) {
      info(
        `${group.groupName} cache was not saved (already exists or upload failed)`
      );
    } else {
      info(`${group.groupName} cache saved`);
    }
  } catch (error) {
    warning(
      `${group.groupName} cache save failed: ${(error as any)?.message ?? error}`
    );
  }

  endGroup();
}

/**
 * Post-entrypoint: save each existing system cache group whose restored key
 * does not already match the content-addressed target key.
 */
export async function saveSystemCaches(): Promise<void> {
  const rawState = getState(SYSTEM_CACHE_STATE_NAME);
  if (!rawState) {
    info('No system cache state found; skipping system cache save');
    return;
  }

  const state = parseSystemCacheState(rawState);
  if (!state) {
    return;
  }

  startGroup('Save system assets');
  for (const group of state.groups) {
    await saveCacheGroup(group);
  }
  info('System cache save operations completed');
  endGroup();
}
