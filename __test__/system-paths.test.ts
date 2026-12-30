/**
 * Tests for system-paths selection
 */

import { afterEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  defaultCanAccessDirectory,
  expandTilde,
  isTildePath,
  selectAccessibleCachePaths,
} from '../src/system-paths';

describe('system-paths', () => {
  describe('expandTilde / isTildePath', () => {
    it('recognises tilde paths', () => {
      expect(isTildePath('~')).toBe(true);
      expect(isTildePath('~/.metanorma')).toBe(true);
      expect(isTildePath('/root/.metanorma')).toBe(false);
      expect(isTildePath('relative/path')).toBe(false);
    });

    it('expands ~ using the home directory', () => {
      expect(expandTilde('~/.metanorma', '/home/runner')).toBe(
        path.join('/home/runner', '.metanorma')
      );
      expect(expandTilde('~', '/home/runner')).toBe('/home/runner');
      expect(expandTilde('/root/.metanorma', '/home/runner')).toBe(
        '/root/.metanorma'
      );
    });

    it('returns undefined when a tilde path has no home directory', () => {
      expect(expandTilde('~/.metanorma', '')).toBeUndefined();
    });
  });

  describe('selectAccessibleCachePaths', () => {
    it('selects HOME paths even when they do not exist or nothing is accessible', () => {
      const selected = selectAccessibleCachePaths(
        ['~/.metanorma', '/root/.metanorma', '~/.fontist', '/config/fonts'],
        {
          home: '/home/runner',
          isRoot: false,
          canAccessDirectory: () => false,
        }
      );

      expect(selected).toEqual([
        {
          configPath: '~/.metanorma',
          expandedPath: '/home/runner/.metanorma',
        },
        {
          configPath: '~/.fontist',
          expandedPath: '/home/runner/.fontist',
        },
      ]);
    });

    it('excludes /root paths on non-root runners when /root is inaccessible', () => {
      const selected = selectAccessibleCachePaths(['/root/.metanorma'], {
        home: '/home/runner',
        isRoot: false,
        canAccessDirectory: (directory) => directory !== '/root',
      });

      expect(selected).toEqual([]);
    });

    it('includes /root paths when running as root', () => {
      const selected = selectAccessibleCachePaths(['/root/.metanorma'], {
        home: '/home/runner',
        isRoot: true,
        canAccessDirectory: () => false,
      });

      expect(selected).toEqual([
        {
          configPath: '/root/.metanorma',
          expandedPath: '/root/.metanorma',
        },
      ]);
    });

    it('includes /root paths when HOME is /root', () => {
      const selected = selectAccessibleCachePaths(['/root/.metanorma'], {
        home: '/root',
        isRoot: false,
        canAccessDirectory: () => false,
      });

      expect(selected).toEqual([
        {
          configPath: '/root/.metanorma',
          expandedPath: '/root/.metanorma',
        },
      ]);
    });

    it('includes /config/fonts only when its parent is accessible', () => {
      const accessible = selectAccessibleCachePaths(['/config/fonts'], {
        home: '/home/runner',
        isRoot: false,
        canAccessDirectory: (directory) => directory === '/config',
      });
      expect(accessible).toEqual([
        { configPath: '/config/fonts', expandedPath: '/config/fonts' },
      ]);

      const inaccessible = selectAccessibleCachePaths(['/config/fonts'], {
        home: '/home/runner',
        isRoot: false,
        canAccessDirectory: () => false,
      });
      expect(inaccessible).toEqual([]);
    });

    it('deduplicates HOME and /root paths when HOME is /root', () => {
      const selected = selectAccessibleCachePaths(
        ['~/.metanorma', '/root/.metanorma'],
        {
          home: '/root',
          isRoot: false,
          canAccessDirectory: () => false,
        }
      );

      expect(selected).toEqual([
        {
          configPath: '~/.metanorma',
          expandedPath: '/root/.metanorma',
        },
      ]);
    });

    it('skips tilde paths when no home directory is available', () => {
      const selected = selectAccessibleCachePaths(['~/.metanorma'], {
        home: '',
        isRoot: false,
        canAccessDirectory: () => true,
      });

      expect(selected).toEqual([]);
    });
  });

  describe('defaultCanAccessDirectory', () => {
    const tempDirectories: string[] = [];

    afterEach(() => {
      for (const directory of tempDirectories.splice(0)) {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    });

    it('accepts a real accessible directory and rejects files and missing paths', () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-paths-'));
      tempDirectories.push(root);
      const file = path.join(root, 'file.txt');
      fs.writeFileSync(file, 'content');

      expect(defaultCanAccessDirectory(root)).toBe(true);
      expect(defaultCanAccessDirectory(file)).toBe(false);
      expect(defaultCanAccessDirectory(path.join(root, 'missing'))).toBe(false);
    });
  });
});
