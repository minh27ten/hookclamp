---
name: opencore-export
description: Export a clean, standalone public MIT core repository from a private monorepo with deterministic file exclusion, stub replacement, package.json script stripping, fail-closed leak scanning, and optional post-export build verification. Use when preparing open-core releases or auditing any directory for leaked internal tokens and machine-specific paths.
license: MIT
compatibility: Requires Node.js >= 20.0.0. Zero external dependencies.
metadata:
  author: minh27ten
  version: "0.1.0"
---

# Open-Core Export

Publish a clean public core from a private codebase without hand-copying files or risking accidental leaks of private modules, internal scripts, or machine-specific paths.

## When to Apply

- You maintain a single private repo containing both public core code and private extensions (`src/pro/`, internal scripts, private samples).
- You need repeatable, fail-closed staging into a separate public Git working tree while preserving its `.git/` history.
- You want an automated pre-publish scan that rejects forbidden basenames, private tokens, disallowed `package.json` scripts, and absolute filesystem paths.

## Workflow

1. **Create `opencore.config.json`** following [references/export-checklist.md](references/export-checklist.md) and `templates/opencore.config.example.json`.
2. **Preview the export plan** without writing files:
   ```bash
   npx hookclamp export --config ./opencore.config.json --dry-run
   ```
3. **Run the fail-closed export** and optional clean-room build verification:
   ```bash
   npx hookclamp export --config ./opencore.config.json --verify-build
   ```
   - Preserves `.git/` and `node_modules/` inside `targetDir`.
   - Removes stale tracked/untracked files outside `.git/` and `node_modules/`.
   - Applies file replacements (for example swapping a private module entry with a public stub).
   - Strips private scripts and metadata fields from `package.json`.
   - Runs `scanDirectoryForLeaks` fail-closed: any finding returns exit code `1` and skips `verifyCommands`.
4. **Audit an existing directory anytime** without re-exporting:
   ```bash
   npx hookclamp export --config ./opencore.config.json --check-only
   ```
5. **Quick ad-hoc scan** (great in CI or before opening a PR):
   ```bash
   npx hookclamp scan . --exclude node_modules,.git --fail-on-abs-paths
   ```

## Fail-Closed Guarantees

- Never silently ignore a scan finding. Fix the exclusion rule, replacement stub, or source text, then re-run export from scratch.
- Always run `--verify-build` in the exported directory so the public repo is confirmed buildable and testable on its own before pushing.
