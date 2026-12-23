# Open-Core Export Checklist & Schema

Use this reference when configuring `opencore.config.json` for `hookclamp export`.

## Minimal Config Structure

```json
{
  "sourceDir": "./acme-monorepo",
  "targetDir": "./acme-core-public",
  "excludePaths": [
    "src/pro",
    "internal-docs",
    "samples/pro-fixtures",
    "scripts/release-private.mjs",
    "AGENTS.md"
  ],
  "replacements": [
    {
      "from": "src/pro/public-stub.ts",
      "to": "src/pro/index.ts"
    }
  ],
  "stripPackageScripts": [
    "build:pro",
    "release:private",
    "sync:public"
  ],
  "stripPackageFields": [
    "private"
  ],
  "leakPolicy": {
    "excludeDirs": ["node_modules", ".git"],
    "forbiddenBasenames": ["AGENTS.md", "private-roadmap.md"],
    "forbiddenTokens": ["acme-monorepo", "ACME_INTERNAL_TOKEN"],
    "forbiddenRegexes": ["sk-[a-zA-Z0-9]{20,}"],
    "failOnAbsolutePaths": true
  },
  "verifyCommands": [
    {
      "id": "public-test",
      "cmd": "npm test",
      "summaryPattern": "pass\\s+\\d+"
    }
  ]
}
```

## Pre-Push Audit Checklist

1. **Dry-run reviewed:** `planned` list contains zero private modules, fixtures, or internal docs.
2. **Stub parity verified:** every replaced entry point exposes the exact types/exports imported by public core files.
3. **Zero disallowed scripts:** `package.json` in `targetDir` contains only commands that work inside the standalone public repo.
4. **Zero leaks:** `leakPolicy` covers private repo names, internal folders, secret tokens, and `failOnAbsolutePaths: true`.
5. **Standalone verification green:** `--verify-build` passes inside `targetDir` without reaching back into `sourceDir`.
6. **Clean git history:** inspect `git status` and `git diff` inside `targetDir`, commit on `main`, tag immutably, and push without `--force`.
