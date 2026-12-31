/**
 * Post entrypoint for the metanorma-cache action.
 *
 * Runs at the end of the job, after the build has populated the system
 * directories and the site output, and saves the cache groups and site
 * output recorded by the main step.
 */

import { setFailed } from '@actions/core';
import { saveSystemCaches } from './system-cache-manager.js';
import { saveSiteOutput } from './site-cache-manager.js';

async function run(): Promise<void> {
  try {
    await saveSystemCaches();
    await saveSiteOutput();
  } catch (error) {
    setFailed(`${(error as Error)?.message ?? error}`);
  }
}

run();
