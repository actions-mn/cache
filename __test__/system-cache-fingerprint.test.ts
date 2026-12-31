/**
 * Tests for the system cache content fingerprint
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { computeSystemCacheFingerprint } from '../src/system-cache-fingerprint';
import type { ICachePathEntry } from '../src/system-paths';

describe('computeSystemCacheFingerprint', () => {
  let root: string;
  let directory: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'system-fingerprint-'));
    directory = path.join(root, 'metanorma');
    fs.mkdirSync(path.join(directory, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(directory, 'a.json'), 'a');
    fs.writeFileSync(path.join(directory, 'nested', 'b.txt'), 'b');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  const entry = (): ICachePathEntry => ({
    configPath: '~/.metanorma',
    expandedPath: directory,
  });

  it('returns undefined when no selected path exists', () => {
    expect(
      computeSystemCacheFingerprint([
        {
          configPath: '~/.metanorma',
          expandedPath: path.join(root, 'missing'),
        },
      ])
    ).toBeUndefined();
  });

  it('is deterministic for identical trees with matching metadata at different locations', () => {
    const fixedMtime = new Date('2024-01-01T00:00:00Z');
    fs.utimesSync(path.join(directory, 'a.json'), fixedMtime, fixedMtime);
    fs.utimesSync(
      path.join(directory, 'nested', 'b.txt'),
      fixedMtime,
      fixedMtime
    );

    const second = fs.mkdtempSync(path.join(os.tmpdir(), 'fingerprint-copy-'));
    try {
      fs.mkdirSync(path.join(second, 'nested'));
      fs.writeFileSync(path.join(second, 'a.json'), 'a');
      fs.writeFileSync(path.join(second, 'nested', 'b.txt'), 'b');
      fs.utimesSync(path.join(second, 'a.json'), fixedMtime, fixedMtime);
      fs.utimesSync(
        path.join(second, 'nested', 'b.txt'),
        fixedMtime,
        fixedMtime
      );

      const first = computeSystemCacheFingerprint([entry()]);
      const secondHash = computeSystemCacheFingerprint([
        { configPath: '~/.metanorma', expandedPath: second },
      ]);

      expect(first).toBeDefined();
      expect(secondHash).toBe(first);
    } finally {
      fs.rmSync(second, { recursive: true, force: true });
    }
  });

  it('changes when file content changes', () => {
    const before = computeSystemCacheFingerprint([entry()]);
    fs.writeFileSync(path.join(directory, 'a.json'), 'changed');
    const after = computeSystemCacheFingerprint([entry()]);

    expect(after).not.toBe(before);
  });

  it('changes when a file is modified in place with the same size', () => {
    const before = computeSystemCacheFingerprint([entry()]);
    const fixedMtime = new Date('2024-01-01T00:00:00Z');
    const laterMtime = new Date('2024-01-02T00:00:00Z');
    fs.utimesSync(path.join(directory, 'a.json'), fixedMtime, fixedMtime);
    const withFixedMtime = computeSystemCacheFingerprint([entry()]);

    fs.writeFileSync(path.join(directory, 'a.json'), 'z');
    fs.utimesSync(path.join(directory, 'a.json'), laterMtime, laterMtime);
    const after = computeSystemCacheFingerprint([entry()]);

    expect(before).not.toBe(withFixedMtime);
    expect(after).not.toBe(withFixedMtime);
  });

  it('changes when a file is renamed with unchanged content', () => {
    const before = computeSystemCacheFingerprint([entry()]);
    fs.renameSync(
      path.join(directory, 'a.json'),
      path.join(directory, 'renamed.json')
    );
    const after = computeSystemCacheFingerprint([entry()]);

    expect(after).not.toBe(before);
  });

  it('changes when files are added or removed', () => {
    const before = computeSystemCacheFingerprint([entry()]);
    fs.writeFileSync(path.join(directory, 'nested', 'c.txt'), 'c');
    const added = computeSystemCacheFingerprint([entry()]);
    fs.rmSync(path.join(directory, 'nested', 'c.txt'));
    const removed = computeSystemCacheFingerprint([entry()]);

    expect(added).not.toBe(before);
    expect(removed).toBe(before);
  });

  it('fingerprints single-file entries and empty directories', () => {
    const fileEntry: ICachePathEntry = {
      configPath: '~/.metanorma-ietf-workgroup-cache.json',
      expandedPath: path.join(root, 'workgroup.json'),
    };
    expect(computeSystemCacheFingerprint([fileEntry])).toBeUndefined();

    fs.writeFileSync(fileEntry.expandedPath, '{}');
    const first = computeSystemCacheFingerprint([fileEntry]);
    expect(first).toBeDefined();

    fs.writeFileSync(fileEntry.expandedPath, '{"updated":true}');
    expect(computeSystemCacheFingerprint([fileEntry])).not.toBe(first);

    const emptyDirectory = path.join(root, 'empty');
    fs.mkdirSync(emptyDirectory);
    const emptyHash = computeSystemCacheFingerprint([
      { configPath: '~/.empty', expandedPath: emptyDirectory },
    ]);
    expect(emptyHash).toBeDefined();
    fs.writeFileSync(path.join(emptyDirectory, 'file'), 'x');
    expect(
      computeSystemCacheFingerprint([
        { configPath: '~/.empty', expandedPath: emptyDirectory },
      ])
    ).not.toBe(emptyHash);
  });
});
