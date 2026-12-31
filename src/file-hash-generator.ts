/**
 * File hash generator for cache key creation
 */

import { info, warning } from '@actions/core';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { glob } from 'glob';
import type { IMetanormaManifest } from './manifest-parser.js';
import { ValidationError } from './errors.js';

/**
 * Files that decide what the build renders, wherever the manifest lives: a
 * dependency change that touches only the lockfile must invalidate the
 * cached site.
 */
export const BUILD_DEPENDENCY_FILES = ['Gemfile.lock', 'Gemfile'];

/**
 * Generated/output artifacts and cache directories that must never influence
 * the site cache key, even when they live under a source directory.
 */
export const HASH_IGNORE_PATTERNS = [
  '**/.git/**',
  '**/_site/**',
  '**/.build-cache/**',
  '**/*.html',
  '**/*.presentation.xml',
];

/**
 * Generate cache hash patterns from manifest and extra input
 *
 * @param manifestPath - Path to the manifest file
 * @param manifest - Parsed manifest object
 * @param extraInput - Additional directories that affect the build
 * @returns Set of glob patterns for hashing
 */
export function generateHashPatterns(
  manifestPath: string,
  manifest: IMetanormaManifest,
  extraInput: string
): Set<string> {
  const basePath = path.dirname(manifestPath);
  const documentPaths = manifest.metanorma?.source?.files || [];

  const matchPatterns = new Set<string>(
    documentPaths
      .map((documentPath) => path.dirname(documentPath))
      .map((documentPath) => path.join(basePath, documentPath, '**'))
      .filter((pattern) => pattern !== path.join(basePath, '**'))
  );

  // The manifest itself decides what is rendered, so its content is part of
  // the key even when it is not listed in extra-input or source.files.
  matchPatterns.add(path.join(basePath, path.basename(manifestPath)));

  if (extraInput) {
    const extraInputs = extraInput.split(/[\n,]/);
    for (const input of extraInputs) {
      const trimmed = input.trim();
      if (trimmed) {
        // Validate for path traversal attempts
        if (trimmed.includes('..')) {
          throw new ValidationError(
            `Extra input path "${trimmed}" contains "..", which is not allowed.`
          );
        }
        const normalized = trimmed.replace(/[\\/]+$/, '');
        // Extra inputs are directories: a bare directory path matches no
        // files with glob(..., { nodir: true }), so recurse into it.
        const recursive =
          normalized === '**' || normalized.endsWith('/**')
            ? normalized
            : `${normalized}/**`;
        matchPatterns.add(path.join(basePath, recursive));
      }
    }
  }

  // Dependency manifests pin the toolchain (metanorma-cli and flavors). They
  // may live next to the manifest (source-path) or at the workspace root, so
  // hash both locations; a missing file matches nothing.
  const dependencyRoots = new Set<string>([basePath]);
  const workspace = process.env.GITHUB_WORKSPACE;
  if (workspace) {
    dependencyRoots.add(workspace);
  }
  for (const root of dependencyRoots) {
    for (const file of BUILD_DEPENDENCY_FILES) {
      matchPatterns.add(path.join(root, file));
    }
  }

  // Remove invalid patterns
  const invalidPatterns = ['**', '.', '', '...', './..'];
  for (const pattern of invalidPatterns) {
    matchPatterns.delete(pattern);
  }

  return matchPatterns;
}

/**
 * Find the non-glob directory prefix of a glob pattern. Literal file paths
 * use their parent directory.
 */
function patternRoot(pattern: string): string {
  const resolved = path.resolve(pattern);
  const parsed = path.parse(resolved);
  const segments = resolved.slice(parsed.root.length).split(path.sep);
  const clean: string[] = [];
  for (const segment of segments) {
    if (/[*?[\]{}()!+@]/.test(segment)) {
      break;
    }
    clean.push(segment);
  }
  if (clean.length === segments.length) {
    return path.dirname(resolved);
  }
  return path.join(parsed.root, ...clean);
}

function commonAncestor(first: string, second: string): string {
  let candidate = first;
  for (;;) {
    const relative = path.relative(candidate, second);
    if (
      relative === '' ||
      (!relative.startsWith('..') && !path.isAbsolute(relative))
    ) {
      return candidate;
    }
    const parent = path.dirname(candidate);
    if (parent === candidate) {
      return candidate;
    }
    candidate = parent;
  }
}

/**
 * Choose a stable base for relative path labels. Using a common ancestor of
 * the hash patterns (rather than the absolute checkout location) keeps the
 * hash identical for identical project trees checked out elsewhere.
 */
function findHashAnchor(patterns: Set<string>): string {
  const roots = [...patterns].map(patternRoot);
  if (roots.length === 0) {
    return path.resolve('.');
  }
  return roots.reduce((anchor, root) => commonAncestor(anchor, root));
}

function toPosixPath(filePath: string): string {
  return filePath.split(path.sep).join('/').replace(/\\/g, '/');
}

/**
 * Generate hash from file patterns
 *
 * @param patterns - Set of glob patterns
 * @returns Hash string or undefined if no files match
 */
export async function generateHash(
  patterns: Set<string>
): Promise<string | undefined> {
  if (patterns.size === 0) {
    warning('No hash patterns generated');
    return undefined;
  }

  const hashPatterns = [...patterns].join('\n');
  info(`Input directories:\n${hashPatterns}`);

  // Collect all files matching the patterns
  const files = new Set<string>();
  for (const pattern of patterns) {
    try {
      const matchedFiles = await glob(pattern, {
        nodir: true,
        absolute: true,
        ignore: HASH_IGNORE_PATTERNS,
      });
      for (const file of matchedFiles) {
        files.add(file);
      }
    } catch (error) {
      warning(
        `Failed to glob pattern ${pattern}: ${(error as any)?.message ?? error}`
      );
    }
  }

  if (files.size === 0) {
    warning('No files found matching patterns');
    return undefined;
  }

  info(`Found ${files.size} files for hashing`);

  const anchor = findHashAnchor(patterns);
  const entries = [...files]
    .map((file) => ({
      file,
      label: toPosixPath(path.relative(anchor, path.resolve(file))),
    }))
    .sort((first, second) => {
      if (first.label !== second.label) {
        return first.label < second.label ? -1 : 1;
      }
      return first.file < second.file ? -1 : first.file > second.file ? 1 : 0;
    });

  // Compute hash of all files, mixing each file's relative path with its
  // content so renames invalidate the key even when content is unchanged.
  const hash = crypto.createHash('sha256');

  for (const { file, label } of entries) {
    try {
      const content = fs.readFileSync(file);
      hash.update(`file:${label}\0${content.length}\0`);
      hash.update(content);
      hash.update('\0');
    } catch (error) {
      warning(
        `Failed to read file ${file}: ${(error as any)?.message ?? error}`
      );
    }
  }

  const inputHash = hash.digest('hex');
  info(`Input hash: ${inputHash}`);

  return inputHash;
}
