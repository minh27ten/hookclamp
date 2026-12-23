# hookclamp

**Deterministic, zero-dependency guardrails for coding agents.**
Enforce read/write/git boundaries in code, compress verification gate output with failure-log offloading, check documentation parity, and export clean MIT open-core repositories fail-closed.

![hookclamp 24-second terminal demo](docs/demo.gif)

- **Zero dependencies** (pure Node.js ESM, `>= 20.0.0`)
- **Dual-runtime hooks** (auto-detects Antigravity & Claude Code JSON schemas)
- **3 `agentskills.io` skills** ready for `npx skills add`
- **Auditable in minutes** (small, readable `.mjs` modules + `node:test` suite)

---

## Why This Exists

System prompts and Markdown rules are suggestions. Under long sessions, coding agents eventually:

1. Read `.env` files, `secrets/`, or multi-MB build artifacts that bloat context windows.
2. Run `git push --force`, overwrite release tags with `git tag -f`, or bypass file-read rules with `cat` / `Get-Content`.
3. Burn thousands of tokens re-reading noisy test/build logs on every green run.
4. Leak private modules, internal scripts, or machine-specific paths when exporting an open-core repository.

`hookclamp` moves those invariants out of prose and into small, deterministic Node.js tools.

---

## 30-Second Quickstart

### Install the skills (Antigravity, Claude Code, Cursor, Codex, etc.)

```bash
npx skills add minh27ten/hookclamp
```

### Scaffold hook & gate config in any repo

```bash
npx hookclamp init --dir . --runtime both
```

This creates:
- `hookclamp.config.json` (shared policy for hooks, compact gate, and doc parity)
- `.agents/hooks.json` (Antigravity wiring)
- `.claude/settings.hookclamp.json` (Claude Code wiring)

### Run the verification gate locally

```bash
npx hookclamp gate --config ./hookclamp.config.json
```

Use `--quick` during active editing to skip stages flagged `"quick": false`.

---

## Included Skills (`skills/`)

| Skill | What It Covers | Reference |
| :--- | :--- | :--- |
| `boundary-guard` | Dual-schema `PreToolUse`/`SessionStart` hooks blocking protected reads/writes, force-push, force-tag, and shell-reader bypasses | [SKILL.md](skills/boundary-guard/SKILL.md) |
| `compact-gate` | Multi-stage verification with single-line `[PASS]` summaries, failure-log offloading to `.hookclamp-logs/`, LF checks, link/anchor checks, and version sync | [SKILL.md](skills/compact-gate/SKILL.md) |
| `opencore-export` | Clean export from private monorepo to public MIT core with stub swaps, script stripping, fail-closed leak scanning, and `--verify-build` | [SKILL.md](skills/opencore-export/SKILL.md) |

---

## CLI Commands

| Command | Purpose |
| :--- | :--- |
| `hookclamp hook --config <file>` | Evaluate `SessionStart` / `PreToolUse` JSON on `stdin` (auto-detects Antigravity vs Claude Code). |
| `hookclamp gate --config <file> [--quick] [--skip a,b] [--continue-on-error] [--verbose] [--json]` | Run stages, print compact summaries, offload failures to `.hookclamp-logs/`, and report exact output reduction %. |
| `hookclamp doc-check --config <file> [--json]` | Verify LF endings, relative Markdown links, `#heading` anchors, `.gitignore` entries, and `package.json` version sync. |
| `hookclamp scan [dir] [--exclude ...] [--tokens ...] [--basenames ...] [--fail-on-abs-paths] [--json]` | Fail-closed scanner for forbidden basenames, tokens, regexes, disallowed scripts, and absolute paths. |
| `hookclamp export --config <file> [--dry-run] [--check-only] [--verify-build] [--json]` | Mirror public core safely (preserving `.git/`), strip private scripts/fields, scan fail-closed, and optionally verify build/tests. |
| `hookclamp validate-skills [dir] [--json]` | Validate `agentskills.io` `SKILL.md` frontmatter, directory parity, and relative links (up to 3 levels deep). |
| `hookclamp init [--dir .] [--runtime antigravity\|claude-code\|both] [--force]` | Scaffold starter config and runtime hook wiring without overwriting existing files. |

---

## Templates (`templates/`)

- [hookclamp.config.example.json](templates/hookclamp.config.example.json)
- [opencore.config.example.json](templates/opencore.config.example.json)
- [hooks.antigravity.example.json](templates/hooks.antigravity.example.json)
- [hooks.claude-code.example.json](templates/hooks.claude-code.example.json)

---

## Security & Auditability

- **0 runtime dependencies, 0 devDependencies** — nothing hidden in `node_modules/`.
- **0 network calls, 0 telemetry** — runs strictly on local files and `stdin`/`stdout`.
- **Dogfooded self-verification** — `npm run verify` runs `validate-skills`, `node:test`, `doc-check`, and `scan:self --fail-on-abs-paths` against this repository itself.

```bash
npm run verify
```

---

## Engineering Dispatch & License

Short engineering notes on deterministic agent harnesses, offline developer tools, and open-core release workflows: [minh27tendev.substack.com](https://minh27tendev.substack.com/)

Licensed under [MIT](LICENSE) — Copyright (c) 2026 `minh27ten`.
