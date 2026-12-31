[![GitHub tag (latest by date)](https://img.shields.io/github/v/tag/actions-mn/cache)](https://github.com/actions-mn/cache/releases)
[![test](https://github.com/actions-mn/cache/actions/workflows/test.yml/badge.svg)](https://github.com/actions-mn/cache/actions/workflows/test.yml)

# metanorma-cache

Cache metanorma-related assets to speed up CI builds.

## Features

- **System Asset Caching** - Always caches metanorma system directories
- **Site Output Caching** - Conditionally caches generated site output based on source files
- **Cross-Platform** - Works on Linux, macOS, and Windows runners
- **Type-Safe** - Written in TypeScript with full type definitions
- **Modern Stack** - Built with Node 24, ES2024, and Vitest

## Usage

### Basic Usage (System Assets Only)

By default, this action caches metanorma system assets:

```yaml
- uses: actions-mn/cache@v1
```

This caches the following directories across both Docker and Ubuntu environments:
- `~/.metanorma` and `/root/.metanorma`
- `~/.fontist` and `/root/.fontist`
- `~/.relaton` and `/root/.relaton`
- `~/.metanorma-ietf-workgroup-cache.json` and `/root/.metanorma-ietf-workgroup-cache.json`

> **Note**: The action selects paths by platform/user accessibility (not by whether they already exist), so caches are restored into fresh runners where `~/.metanorma`, `~/.fontist`, `~/.relaton` do not exist yet. Updated caches are saved by the action's `post` step at the end of the job. See [Runtime Environments](#runtime-environments) for details.

### Site Output Caching

To cache the generated site output based on your metanorma.yml manifest:

```yaml
- uses: actions-mn/cache@v1
  with:
    cache-site-for-manifest: metanorma.yml
```

This will:
1. Parse your `metanorma.yml` manifest file
2. Hash the manifest itself, all source files listed in `metanorma.source.files`, recursively hash any `extra-input` directories, and include `Gemfile` / `Gemfile.lock` next to the manifest and at the workspace root
3. Mix each file's relative path with its content, ignoring generated artifacts (`*.html`, `*.presentation.xml`, `_site`, `.git`, `.build-cache`)
4. Generate a platform-scoped cache key from the resulting hash (see [Cache Keys and Contents](#cache-keys-and-contents))
5. Restore the site output directory (default: `_site`) in the main step; when the exact key misses, the post step saves the generated site output under the exact key (an exact cache hit skips the save)

### Advanced Configuration

```yaml
- uses: actions-mn/cache@v1
  with:
    cache-site-for-manifest: path/to/metanorma.yml
    extra-input: |
      assets
      templates
      config
    cache-site-path: path/to/site
```

## Inputs

| Input | Description | Default | Required |
|-------|-------------|---------|----------|
| `cache-site-for-manifest` | Path to metanorma.yml manifest file | `''` | No |
| `extra-input` | Comma/line separated directories affecting build (relative to manifest) | `''` | No |
| `cache-site-path` | Path to output site directory, relative to the workspace (pass the path including `source-path` when the manifest lives in a subdirectory) | `_site` | No |
| `restore-previous` | On an exact site cache miss, restore the most recent previous site cache from the same scope (used by incremental `changed-since` builds) | `false` | No |
| `toolchain-version` | Optional toolchain version mixed into the site cache key | `''` | No |

## Outputs

| Output | Description |
|--------|-------------|
| `cache-site-cache-hit` | `"true"` if the exact site cache for the current inputs was restored, `"false"` otherwise |
| `cache-site-cache-key` | Exact site cache key computed for the current inputs |
| `cache-site-matched-key` | Key restored from the cache (exact or previous), empty if none |
| `hash` | Content hash of the site inputs; empty when no manifest is configured |

## Cache Keys and Contents

Each cache entry is independent, so a failure in one group does not
invalidate the others.

| Cache | Key pattern | Contents |
|-------|-------------|----------|
| System — metanorma | `metanorma-home-v3-{os}-{arch}-{fingerprint}` | `~/.metanorma`, `/root/.metanorma` — Metanorma home state |
| System — relaton | `metanorma-relaton-v3-{os}-{arch}-{fingerprint}` | `~/.relaton`, `/root/.relaton` — Relaton bibliographic databases |
| System — fontist | `metanorma-fontist-v3-{os}-{arch}-{fingerprint}` | `~/.fontist`, `/config/fonts`, `/root/.fontist` — fontist formulas and installed fonts |
| System — IETF workgroup | `metanorma-ietf-workgroup-cache-v3-{os}-{arch}-{fingerprint}` | `~/.metanorma-ietf-workgroup-cache.json`, `/root/.metanorma-ietf-workgroup-cache.json` — IETF workgroup cache |
| Site output | `metanorma-site-cache-v2-{os}-{arch}[-{toolchain}]-{hash}` | The generated site directory (`cache-site-path`) for the manifests, sources, extra inputs and dependency manifests covered by `{hash}` |

`{os}` and `{arch}` come from the runner (`process.platform` /
`process.arch`). System cache `{fingerprint}` is a SHA-256 of each file's
relative path and file-system metadata (size, modification time, mode),
computed without reading file contents so the post step stays fast on large
fontist and relaton trees. The site cache restore-key prefix is scoped to the
same `metanorma-site-cache-v2-{os}-{arch}` (and toolchain) scope, so caches
from another platform are never restored.

## How It Works

### Runtime Environments

Metanorma CI builds run in **two different environments**. This action handles both automatically:

#### Environment 1: GitHub Actions Ubuntu Runner

When running directly on GitHub Actions `ubuntu-latest` runners:

- **User**: `runner` (non-privileged user)
- **Home directory**: `/home/runner`
- **Accessible paths**:
  - `~/.metanorma` → `/home/runner/.metanorma` ✓
  - `~/.fontist` → `/home/runner/.fontist` ✓
  - `~/.relaton` → `/home/runner/.relaton` ✓
- **Inaccessible paths** (permission denied):
  - `/root/.metanorma` ✗
  - `/root/.fontist` ✗
  - `/root/.relaton` ✗

#### Environment 2: Metanorma Docker Container

When running inside Metanorma Docker containers (via `actions-mn/setup` or directly):

- **User**: `root` (or container user with root privileges)
- **Home directory**: `/root`
- **Accessible paths**:
  - `~/.metanorma` → `/root/.metanorma` ✓
  - `~/.fontist` → `/root/.fontist` ✓
  - `~/.relaton` → `/root/.relaton` ✓
  - `/root/.metanorma` ✓ (same as `~/.metanorma` in container)
  - `/root/.fontist` ✓
  - `/root/.relaton` ✓

#### Automatic Path Detection

This action **automatically detects which paths are accessible**:

1. `~`-expanded paths are always selected for the current user (even when the target directory does not exist yet, so fresh runners can restore into it)
2. Absolute system paths (`/root/...`, `/config/fonts`) are selected only when running as root, when `HOME=/root`, or when their parent directory is accessible
3. Inaccessible paths (like `/root/.metanorma` on Ubuntu runners) are skipped
4. Duplicate expanded paths are collapsed
5. This prevents `EACCES: permission denied` errors

**Example** - On Ubuntu runner, only these paths are cached:
```bash
# Cached:
/home/runner/.metanorma
/home/runner/.fontist
/home/runner/.relaton

# Skipped (permission denied):
/root/.metanorma
/root/.fontist
/root/.relaton
```

**Example** - In Docker container, all paths are cached:
```bash
# Cached:
/root/.metanorma
/root/.fontist
/root/.relaton
```

### Two-Tier Caching

This action implements a two-tier caching strategy:

1. **System Cache (Always)** - Caches metanorma installation assets
   - Four independent cache entries (not one combined cache):
     - `metanorma-home` → `~/.metanorma`, `/root/.metanorma`
     - `metanorma-relaton` → `~/.relaton`, `/root/.relaton`
     - `metanorma-fontist` → `~/.fontist`, `/config/fonts`, `/root/.fontist`
     - `metanorma-ietf-workgroup-cache` → `~/.metanorma-ietf-workgroup-cache.json`, `/root/...`
   - The main step restores each group with a run-scoped primary key and rolling restore keys (versioned prefix `metanorma-home-v3-{os}-{arch}-` plus the legacy bare key as fallback)
   - The post step saves each existing group (when the restored key is not already the exact target key) under a content-addressed key `{group}-v3-{os}-{arch}-{fingerprint}`, so immutable GitHub caches can refresh and never collide across OSes
   - `{fingerprint}` hashes file metadata (path, size, modification time, mode) rather than file contents, so the post step does not read large fontist/relaton trees.
     `v3` bumped the system key version when the fingerprint moved from content hashing to metadata hashing.

2. **Site Cache (Conditional)** - Caches generated site output
   - Key: `metanorma-site-cache-v2-{os}-{arch}[-{toolchain}]-{hash}`
   - Hash computed from source files, manifest, extra inputs and dependency manifests
   - Restore-key prefix is scoped to `metanorma-site-cache-v2-{os}-{arch}[-{toolchain}]-`
   - Only enabled when `cache-site-for-manifest` is provided
   - The main step restores the site output; the post step saves it under the exact key after the build, unless the exact cache was already a hit. The post step only runs when the job succeeds (`post-if: success()`), so a failed build never caches a partial site.

### Cache Key Generation

The site cache key is generated by:
1. Reading `metanorma.source.files` from the manifest
2. Extracting parent directories of each source file
3. Adding the manifest file itself and any `extra-input` directories (recursively)
4. Adding dependency manifests (`Gemfile.lock`, `Gemfile`) next to the manifest and at the workspace root
5. Computing a SHA256 hash mixing each matched file's relative path with its content, ignoring generated outputs and cache directories (`*.html`, `*.presentation.xml`, `_site`, `.git`, `.build-cache`)

This ensures the cache is invalidated when any source file changes, is renamed, when the manifest or extra inputs change, or when dependencies change, while build artifacts do not affect the key.

### Shared System Cache

The system cache (`metanorma-cache`) is **shared across all repositories** that use this action. This is intentional because:

- Metanorma fonts are universal and reusable across projects
- Fontist and Relaton caches contain generic data
- Sharing reduces overall cache storage and improves hit rates

**Note**: Your repository's site cache is **unique** to your project (based on your source file hashes).

## Example Workflow

```yaml
name: Build Metanorma Site

on: [push, pull_request]

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7

      - uses: actions-mn/setup@v1

      - uses: actions-mn/cache@v1
        with:
          cache-site-for-manifest: metanorma.yml
          cache-site-path: site

      - uses: actions-mn/site-gen@v1
        with:
          source-path: .
          config-file: metanorma.yml
          agree-to-terms: true
          output-dir: site
```

## Troubleshooting

### Cache Not Working

If caching doesn't seem to be working:

1. **Check the cache key**: Ensure your `metanorma.yml` file exists and has valid `source.files` entries
2. **Verify file paths**: All source files must exist relative to the manifest file location
3. **Check cache size**: GitHub Actions cache has a 10GB per repository limit

### Manifest Validation Errors

The action validates manifest files and will fail with clear error messages for:

- **Non-existent files**: `Manifest file "path/to/metanorma.yml" does not exist`
- **Wrong extension**: `Manifest file must have .yml or .yaml extension`
- **Path is directory**: `Path is a directory, not a file`
- **Home directory paths**: `Path starts with ~. Use "$HOME" instead`
- **Path traversal**: Paths containing `..` are rejected for security reasons

### Cache Miss After Source Changes

This is expected behavior. The cache key is computed from the hash of all source files. When any source file changes:

1. The hash changes
2. A new cache key is generated
3. Cache miss occurs and new output is built
4. New output is cached for future runs

### System Cache vs Site Cache

- **System Cache** (`~/.metanorma`, `~/.fontist`, `~/.relaton`) is always cached regardless of inputs
- **Site Cache** only runs when `cache-site-for-manifest` is provided
- If you only need system caching, use the action without any inputs

### Permissions Errors

The action requires no special permissions for basic caching. If you see permission errors:

- Ensure the workflow has `contents: read` permission (default on public repos)
- For private repos, you may need to explicitly set `permissions: contents: read`

**Note**: This action automatically handles permission errors for cache paths. Inaccessible paths (like `/root/.metanorma` on Ubuntu runners where the user is `runner`, not `root`) are silently skipped because path selection checks accessibility rather than existence. Nonexistent HOME paths are still selected and restored into.

## Testing

### Automated Tests

This repository includes comprehensive tests:

| Test Type | Description | Location |
|-----------|-------------|----------|
| Unit Tests | Vitest tests for action logic (mocked cache) | `__test__/*.test.ts` |
| Integration Tests | Real Metanorma builds on multiple OSes | `.github/workflows/integration-test.yml` |
| Environment Tests | Docker vs Ubuntu runner scenarios | `.github/workflows/test.yml` |

### Running Tests Locally

```bash
# Install dependencies
npm ci

# Run unit tests
npm test

# Run linting
npm run lint

# Run format check
npm run format-check

# Build production bundle
npm run build
```

### Test Scenarios Covered

The integration tests cover these scenarios:

1. **Cold Start (No Cache)** - First time running, no cache exists
2. **Warm Start (Cache Hit)** - Second run with cache from previous run
3. **Ubuntu Runner** - Running on GitHub Actions `ubuntu-latest` (user: `runner`)
4. **Docker Container** - Running inside Metanorma Docker (user: `root`)
5. **Cross-Platform** - Linux, macOS, Windows
6. **Site Cache** - Manifest-based site output caching
7. **System Cache Only** - Without manifest (just fonts/relaton)

## License

MIT
