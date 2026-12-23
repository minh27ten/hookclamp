import fs from 'node:fs';
import path from 'node:path';

function writeIfAllowed(targetPath, content, force, written, skipped) {
  if (fs.existsSync(targetPath) && !force) {
    skipped.push(targetPath);
    return;
  }
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  fs.writeFileSync(targetPath, content, 'utf8');
  written.push(targetPath);
}

export function initHookclamp(options = {}) {
  const targetDir = path.resolve(options.dir ?? '.');
  const runtime = String(options.runtime ?? 'both').toLowerCase();
  const force = Boolean(options.force);
  const written = [];
  const skipped = [];

  const starterConfig = {
    schemaVersion: 1,
    hooks: {
      sessionMessage: 'hookclamp active | Respect read/write boundaries and run compact gates before handoff.',
      readDeny: ['.env', '.env.*', '**/secrets/**', 'dist/*.html'],
      writeDeny: ['dist/**', 'releases/**'],
      blockForcePush: true,
      allowForceWithLease: false,
      blockForceTag: true,
      blockShellReadBypass: true,
      shellDenyPatterns: [],
    },
    gate: {
      logDir: '.hookclamp-logs',
      tailLines: 30,
      stages: [
        { id: 'test', cmd: 'npm test', quick: true, summaryPattern: 'pass\\s+\\d+' },
      ],
    },
    docs: {
      rootDir: '.',
      lfCheckExtensions: ['.md', '.mjs', '.json'],
      excludeDirs: ['node_modules', '.git', '.hookclamp-logs'],
      checkLocalLinks: true,
      gitignoreRequired: ['node_modules/', '.hookclamp-logs/'],
    },
  };

  writeIfAllowed(
    path.join(targetDir, 'hookclamp.config.json'),
    `${JSON.stringify(starterConfig, null, 2)}\n`,
    force,
    written,
    skipped
  );

  if (runtime === 'antigravity' || runtime === 'both') {
    const agHooks = {
      'hookclamp': {
        SessionStart: [
          {
            type: 'command',
            command: 'npx hookclamp hook --config ./hookclamp.config.json',
            timeout: 10,
          },
        ],
        PreToolUse: [
          {
            matcher:
              'read_file|view_file|grep_search|find_by_name|edit_file|write_file|run_command',
            hooks: [
              {
                type: 'command',
                command: 'npx hookclamp hook --config ./hookclamp.config.json',
                timeout: 10,
              },
            ],
          },
        ],
      },
    };
    writeIfAllowed(
      path.join(targetDir, '.agents', 'hooks.json'),
      `${JSON.stringify(agHooks, null, 2)}\n`,
      force,
      written,
      skipped
    );
  }

  if (runtime === 'claude-code' || runtime === 'both') {
    const ccHooks = {
      hooks: {
        SessionStart: [
          {
            matcher: '',
            hooks: [
              {
                type: 'command',
                command: 'npx hookclamp hook --config ./hookclamp.config.json',
                timeout: 10,
              },
            ],
          },
        ],
        PreToolUse: [
          {
            matcher: 'Read|Grep|Glob|Write|Edit|MultiEdit|Bash',
            hooks: [
              {
                type: 'command',
                command: 'npx hookclamp hook --config ./hookclamp.config.json',
                timeout: 10,
              },
            ],
          },
        ],
      },
    };
    writeIfAllowed(
      path.join(targetDir, '.claude', 'settings.hookclamp.json'),
      `${JSON.stringify(ccHooks, null, 2)}\n`,
      force,
      written,
      skipped
    );
  }

  return {
    ok: true,
    targetDir,
    runtime,
    written: written.map((p) => path.relative(targetDir, p).replace(/\\/g, '/')),
    skipped: skipped.map((p) => path.relative(targetDir, p).replace(/\\/g, '/')),
  };
}
