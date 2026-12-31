/**
 * End-to-end tests for site cache key generation on a real filesystem.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { generateHash, generateHashPatterns } from '../src/file-hash-generator';
import { parseManifest } from '../src/manifest-parser';

describe('site cache key', () => {
  let root: string;
  let manifestPath: string;
  let originalWorkspace: string | undefined;

  const writeProject = (directory: string): void => {
    fs.mkdirSync(path.join(directory, 'documents'));
    fs.mkdirSync(path.join(directory, 'assets', 'nested'), {
      recursive: true,
    });
    fs.writeFileSync(
      path.join(directory, 'metanorma.yml'),
      'metanorma:\n  source:\n    files:\n      - documents/index.adoc\n'
    );
    fs.writeFileSync(
      path.join(directory, 'documents', 'index.adoc'),
      '= Hello\n'
    );
    fs.writeFileSync(
      path.join(directory, 'documents', 'other.adoc'),
      '= Other\n'
    );
    fs.writeFileSync(path.join(directory, 'assets', 'logo.svg'), '<svg/>');
    fs.writeFileSync(
      path.join(directory, 'assets', 'nested', 'font.txt'),
      'font'
    );
    fs.writeFileSync(path.join(directory, 'Gemfile.lock'), 'lock');
    fs.writeFileSync(path.join(directory, 'Gemfile'), 'gem');
  };

  const hashOf = async (
    manifestFile = manifestPath,
    extraInput = 'assets'
  ): Promise<string | undefined> => {
    const manifest = parseManifest(manifestFile);
    const patterns = generateHashPatterns(manifestFile, manifest, extraInput);
    return generateHash(patterns);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'site-cache-key-'));
    originalWorkspace = process.env.GITHUB_WORKSPACE;
    process.env.GITHUB_WORKSPACE = root;
    writeProject(root);
    manifestPath = path.join(root, 'metanorma.yml');
  });

  afterEach(() => {
    if (originalWorkspace === undefined) {
      delete process.env.GITHUB_WORKSPACE;
    } else {
      process.env.GITHUB_WORKSPACE = originalWorkspace;
    }
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('invalidates when a file in an extra-input directory changes', async () => {
    const before = await hashOf();

    fs.writeFileSync(path.join(root, 'assets', 'nested', 'font.txt'), 'other');
    const after = await hashOf();

    expect(before).toBeDefined();
    expect(after).toBeDefined();
    expect(after).not.toBe(before);
  });

  it('invalidates when the manifest itself changes', async () => {
    const before = await hashOf();

    fs.appendFileSync(manifestPath, '# manifest edit\n');
    const after = await hashOf();

    expect(before).toBeDefined();
    expect(after).not.toBe(before);
  });

  it('invalidates when a source file is renamed with unchanged content', async () => {
    const before = await hashOf();

    fs.renameSync(
      path.join(root, 'documents', 'other.adoc'),
      path.join(root, 'documents', 'renamed.adoc')
    );
    const after = await hashOf();

    expect(before).toBeDefined();
    expect(after).not.toBe(before);
  });

  it('ignores generated outputs and cache directories', async () => {
    const before = await hashOf();

    const generated = [
      'documents/index.html',
      'documents/index.presentation.xml',
      'documents/_site/index.html',
      'documents/.git/config',
      'documents/.build-cache/entry.json',
    ];
    for (const relative of generated) {
      const file = path.join(root, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, 'generated');
    }
    const after = await hashOf();

    expect(before).toBeDefined();
    expect(after).toBe(before);
  });

  it('invalidates when a dependency manifest changes', async () => {
    const before = await hashOf();

    fs.writeFileSync(path.join(root, 'Gemfile.lock'), 'changed lock');
    const after = await hashOf();

    expect(before).toBeDefined();
    expect(after).not.toBe(before);
  });

  it('produces the same key for identical trees at different paths', async () => {
    const first = await hashOf();

    const secondRoot = fs.mkdtempSync(
      path.join(os.tmpdir(), 'site-cache-key-copy-')
    );
    try {
      writeProject(secondRoot);
      process.env.GITHUB_WORKSPACE = secondRoot;
      const second = await hashOf(path.join(secondRoot, 'metanorma.yml'));

      expect(first).toBeDefined();
      expect(second).toBe(first);
    } finally {
      fs.rmSync(secondRoot, { recursive: true, force: true });
    }
  });

  it('hashes Gemfile/Gemfile.lock next to a subdirectory manifest', async () => {
    const subdir = path.join(root, 'project');
    fs.mkdirSync(path.join(subdir, 'documents'), { recursive: true });
    fs.writeFileSync(
      path.join(subdir, 'metanorma.yml'),
      'metanorma:\n  source:\n    files:\n      - documents/index.adoc\n'
    );
    fs.writeFileSync(path.join(subdir, 'documents', 'index.adoc'), '= Hello\n');
    fs.writeFileSync(path.join(subdir, 'Gemfile.lock'), 'sub-lock');
    fs.writeFileSync(path.join(subdir, 'Gemfile'), 'sub-gem');

    const manifest = path.join(subdir, 'metanorma.yml');
    const before = await hashOf(manifest, '');
    fs.writeFileSync(path.join(subdir, 'Gemfile.lock'), 'sub-lock-v2');
    const after = await hashOf(manifest, '');

    expect(before).toBeDefined();
    expect(after).not.toBe(before);
  });

  it('hashes Gemfile/Gemfile.lock at the workspace root for a subdirectory manifest', async () => {
    const subdir = path.join(root, 'project');
    fs.mkdirSync(path.join(subdir, 'documents'), { recursive: true });
    fs.writeFileSync(
      path.join(subdir, 'metanorma.yml'),
      'metanorma:\n  source:\n    files:\n      - documents/index.adoc\n'
    );
    fs.writeFileSync(path.join(subdir, 'documents', 'index.adoc'), '= Hello\n');

    const manifest = path.join(subdir, 'metanorma.yml');
    const before = await hashOf(manifest, '');
    fs.writeFileSync(path.join(root, 'Gemfile.lock'), 'root-lock-changed');
    const after = await hashOf(manifest, '');

    expect(before).toBeDefined();
    expect(after).not.toBe(before);
  });
});
