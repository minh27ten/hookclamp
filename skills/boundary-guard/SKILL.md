---
name: boundary-guard
description: Enforce deterministic read, write, shell-bypass, and git-safety boundaries for coding agents using PreToolUse and SessionStart hooks across Antigravity and Claude Code. Use when configuring agent safety policies, preventing secret or giant-artifact reads, blocking force-pushes, or wiring dual-runtime hook configs.
license: MIT
compatibility: Requires Node.js >= 20.0.0. Zero external dependencies.
metadata:
  author: minh27ten
  version: "0.1.0"
---

# Boundary Guard

Replace fragile prompt-only rules ("please do not read `.env` or force-push") with a deterministic `PreToolUse` and `SessionStart` hook executed before tool calls run.

## When to Apply

- You need to block coding agents from reading secrets (`.env`, `secrets/`) or oversized build/graph artifacts that bloat context.
- You want to prevent direct edits inside generated output directories (`dist/`, `releases/`).
- You want hard code-level protection against `git push --force`, `git tag -f`, and shell-reader bypasses (`cat`, `type`, `Get-Content`).
- You want one policy file that serves both Antigravity and Claude Code hook payloads.

## Workflow

1. **Scaffold config and hook wiring** into the target repo:
   ```bash
   npx hookclamp init --dir . --runtime both
   ```
   Choose `--runtime antigravity` (`.agents/hooks.json`) or `--runtime claude-code` (`.claude/settings.hookclamp.json`) when targeting a single runtime.
2. **Customize `hookclamp.config.json`** (`hooks` section):
   - Add glob, substring, or `re:` regex patterns under `readDeny` and `writeDeny`.
   - Keep `blockForcePush`, `blockForceTag`, and `blockShellReadBypass` enabled (`true`) unless an explicit override is required.
   - Add a short `sessionMessage` injected on `SessionStart` so every new session starts with compact policy context.
3. **Verify hook payloads** by piping sample JSON into the CLI (see [references/hook-schemas.md](references/hook-schemas.md) for exact shapes):
   ```bash
   echo '{"hookEventName":"PreToolUse","toolCall":{"name":"read_file","args":{"Path":".env"}}}' | node bin/hookclamp.mjs hook --config ./hookclamp.config.json
   ```
4. **Keep rules auditable:** Prefer explicit path globs over broad regexes, and never disable `blockShellReadBypass` when protecting secret files.

## Rule Precedence

- Exact basename, substring path segment, `*`/`**` glob, and `re:` regex rules are supported in `readDeny` and `writeDeny`.
- Shell commands are split on `;`, `&&`, `||`, `|`, and newlines before checking git safety flags, `shellDenyPatterns`, and shell readers (`cat`, `type`, `more`, `less`, `head`, `tail`, `Get-Content`, `gc`).
- When a rule matches, the hook emits a `deny` decision with an explicit reason so the agent immediately switches to a sanctioned workflow instead of retrying blindly.
