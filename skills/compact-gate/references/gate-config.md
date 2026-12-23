# Gate & Doc-Parity Configuration

Both `gate` and `doc-check` read from a single JSON configuration file (for example `hookclamp.config.json`). Relative paths resolve from the directory containing the config file.

## `gate` Section

```json
{
  "gate": {
    "logDir": ".hookclamp-logs",
    "tailLines": 30,
    "stages": [
      {
        "id": "validate-skills",
        "cmd": "node bin/hookclamp.mjs validate-skills",
        "quick": true,
        "summaryPattern": "PASS:\\s*\\d+\\s+skill\\(s\\)"
      },
      {
        "id": "test",
        "cmd": "npm test",
        "quick": true,
        "summaryPattern": "pass\\s+\\d+"
      },
      {
        "id": "self-scan",
        "cmd": "node bin/hookclamp.mjs scan . --fail-on-abs-paths",
        "quick": false
      }
    ]
  }
}
```

### Stage Fields

| Field | Required | Description |
| :--- | :--- | :--- |
| `id` | Yes | Unique stage identifier used in logs and `--skip`. |
| `cmd` | Yes | Shell command executed for the stage. |
| `cwd` | No | Working directory relative to config file directory. |
| `quick` | No | Set `false` to skip this stage when `--quick` is passed. |
| `summaryPattern` | No | Regex string capturing a short metric appended to `[PASS]` lines. |

## `docs` Section

```json
{
  "docs": {
    "rootDir": ".",
    "lfCheckExtensions": [".md", ".mjs", ".json", ".svg"],
    "excludeDirs": ["node_modules", ".git", ".hookclamp-logs"],
    "checkLocalLinks": true,
    "gitignoreRequired": ["node_modules/", ".hookclamp-logs/"],
    "versionSync": {
      "sourcePackageJson": "package.json",
      "targets": [
        {
          "file": "README.md",
          "pattern": "version:\\s*([0-9]+\\.[0-9]+\\.[0-9]+)"
        }
      ]
    }
  }
}
```

### Checks Performed by `doc-check`

1. **LF Line Endings:** Rejects `\r\n` or bare `\r` in files matching `lfCheckExtensions`.
2. **Local Markdown Links:** Parses `[text](href)` outside fenced code blocks and inline code spans, skips external schemes (`https:`, `mailto:`, etc.), and confirms the target file exists.
3. **Heading Anchors:** When a local `.md` link includes `#slug`, confirms the target file contains a matching GitHub-style heading slug.
4. **`.gitignore` Parity:** Verifies every entry in `gitignoreRequired` exists as an active line in `.gitignore`.
5. **Version Sync:** When `versionSync` is configured, compares `sourcePackageJson.version` against capture group 1 of each target regex.
