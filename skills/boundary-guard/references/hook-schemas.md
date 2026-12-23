# Hook Payload & Response Schemas

`hookclamp hook --config <file>` inspects the incoming JSON on `stdin`, automatically detects the runtime schema, and prints the matching response JSON to `stdout`.

## Schema Detection

- **Claude Code:** detected when any of `hook_event_name`, `tool_name`, or `tool_input` is present at the top level.
- **Antigravity:** default fallback when camelCase keys (`hookEventName`, `toolCall`) are used.

## Antigravity

### `SessionStart` Output

```json
{
  "injectSteps": [
    {
      "systemMessage": {
        "systemMessage": "hookclamp active | ..."
      }
    }
  ]
}
```

### `PreToolUse` Input

```json
{
  "hookEventName": "PreToolUse",
  "toolCall": {
    "name": "read_file",
    "args": {
      "Path": ".env"
    }
  }
}
```

### `PreToolUse` Output

Allow:

```json
{
  "decision": "allow"
}
```

Deny:

```json
{
  "decision": "deny",
  "reason": "[hookclamp] Read boundary violation: \".env\" matched rule \".env\"."
}
```

## Claude Code

### `SessionStart` Output

```json
{
  "hookSpecificOutput": {
    "hookEventName": "SessionStart",
    "additionalContext": "hookclamp active | ..."
  }
}
```

### `PreToolUse` Input

```json
{
  "hook_event_name": "PreToolUse",
  "tool_name": "Bash",
  "tool_input": {
    "command": "git push --force origin main"
  }
}
```

### `PreToolUse` Output

Allow:

```json
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "allow"
  }
}
```

Deny:

```json
{
  "hookSpecificOutput": {
    "hookEventName": "PreToolUse",
    "permissionDecision": "deny",
    "permissionDecisionReason": "[hookclamp] Git safety violation: force-push is blocked by policy."
  }
}
```

## Configuration Keys (`hooks`)

| Key | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `sessionMessage` | `string` | `""` | Text injected on `SessionStart`. |
| `readDeny` | `string[]` | `[]` | Patterns blocked for read/search tools and shell readers. |
| `writeDeny` | `string[]` | `[]` | Patterns blocked for write/edit tools. |
| `blockForcePush` | `boolean` | `true` | Blocks `git push` with `-f` or `--force`. |
| `allowForceWithLease` | `boolean` | `false` | Permits `--force-with-lease` when `true`. |
| `blockForceTag` | `boolean` | `true` | Blocks `git tag` with `-f` or `--force`. |
| `blockShellReadBypass` | `boolean` | `true` | Blocks `cat`/`type`/`Get-Content`/etc. hitting `readDeny`. |
| `shellDenyPatterns` | `string[]` | `[]` | Additional case-insensitive regexes denied in shell commands. |
