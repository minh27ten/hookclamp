---
name: compact-gate
description: Run multi-stage lint, test, build, and doc-parity verification gates with compact single-line pass summaries and automatic failure-log offloading to disk. Use when preventing verbose CLI output from flooding agent context windows or enforcing LF line endings, local markdown links, heading anchors, and package version sync.
license: MIT
compatibility: Requires Node.js >= 20.0.0. Zero external dependencies.
metadata:
  author: minh27ten
  version: "0.1.0"
---

# Compact Gate

Keep verification strict while keeping agent context windows small. Passing stages print one summary line; failing stages offload full stripped stdout/stderr to `.hookclamp-logs/` and return only the trailing lines plus the log path.

## When to Apply

- An agent repeatedly runs `npm test`, linters, or builds whose full output wastes thousands of tokens on every green run.
- You want a single deterministic gate combining code checks and documentation parity (LF endings, relative links, heading anchors, `.gitignore` rules, and version sync).
- You need fast `--quick` inner-loop checks during editing and full checks before handoff or release.

## Workflow

1. **Configure `gate` and `docs`** inside `hookclamp.config.json` (schema details in [references/gate-config.md](references/gate-config.md)).
2. **Run inner-loop verification** while iterating:
   ```bash
   npx hookclamp gate --config ./hookclamp.config.json --quick
   ```
3. **Run full verification** before commit or release:
   ```bash
   npx hookclamp gate --config ./hookclamp.config.json
   ```
4. **Check docs independently** when editing Markdown specs or skills:
   ```bash
   npx hookclamp doc-check --config ./hookclamp.config.json
   ```
5. **Inspect failures from disk** instead of re-running noisily: open only the `.hookclamp-logs/<stage>-<timestamp>.log` file printed by the failed stage (add `.hookclamp-logs/` to `.gitignore`).

## Options

- `--quick`: skips stages flagged with `"quick": false`.
- `--skip stage-a,stage-b`: excludes specific stage IDs for a targeted run.
- `--continue-on-error`: runs all remaining stages after a failure so every issue appears in one pass.
- `--verbose`: prints full stripped output even when a stage passes.
- `--json`: emits structured metrics (`rawChars`, `compactChars`, `reductionPct`, per-stage `durationMs`, and `logPath`).
