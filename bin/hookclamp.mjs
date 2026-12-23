#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { runHookFromStdin } from '../src/boundary-hook.mjs';
import { runCompactGate } from '../src/compact-gate.mjs';
import { runDocParity } from '../src/doc-parity.mjs';
import { scanDirectoryForLeaks } from '../src/leak-scan.mjs';
import { runOpenCoreExport } from '../src/opencore-export.mjs';
import { validateSkillsDirectory } from '../src/skill-validator.mjs';
import { initHookclamp } from '../src/init-scaffold.mjs';

const pkgPath = path.resolve(import.meta.dirname, '..', 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

function printHelp(stream = process.stdout) {
  stream.write(
    [
      `hookclamp v${pkg.version} — Deterministic guardrails for coding agents`,
      '',
      'Usage: hookclamp <command> [options]',
      '',
      'Commands:',
      '  hook --config <file>                     Evaluate SessionStart/PreToolUse JSON on stdin',
      '  gate --config <file> [options]           Run compact verification gate with log offloading',
      '       --quick                             Skip stages marked "quick": false',
      '       --skip <id[,id...]>                 Skip named stage(s)',
      '       --verbose                           Include full output even on pass',
      '       --continue-on-error                 Run remaining stages after a failure',
      '       --json                              Emit structured JSON summary',
      '  doc-check --config <file> [--json]       Check LF endings, local links, anchors, version sync',
      '  scan [dir] [options]                     Scan directory for leaks or absolute paths',
      '       --exclude <dir[,dir...]>            Directory basenames to skip',
      '       --tokens <tok[,tok...]>             Forbidden substrings (case-insensitive)',
      '       --basenames <name[,name...]>        Forbidden file/dir basenames',
      '       --fail-on-abs-paths                 Flag machine-specific absolute paths',
      '       --json                              Emit structured JSON report',
      '  export --config <file> [options]         Open-core export with fail-closed leak scan',
      '       --dry-run                           Preview copy/replace plan without writing',
      '       --check-only                        Only run leak scan against targetDir',
      '       --verify-build                      Run verifyCommands in targetDir after clean scan',
      '       --json                              Emit structured JSON report',
      '  validate-skills [dir] [--json]           Validate agentskills.io SKILL.md structure',
      '  init [options]                           Scaffold guardrails config and hook wiring',
      '       --dir <path>                        Target directory (default: .)',
      '       --runtime <antigravity|claude-code|both>',
      '       --force                             Overwrite existing scaffold files',
      '       --json                              Emit structured JSON report',
      '  --version, -v                            Print version',
      '  --help, -h                               Show this help text',
    ].join('\n') + '\n'
  );
}

function parseFlags(args) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token.startsWith('--')) {
      const eq = token.indexOf('=');
      if (eq !== -1) {
        flags[token.slice(2, eq)] = token.slice(eq + 1);
      } else {
        const key = token.slice(2);
        const next = args[i + 1];
        if (next && !next.startsWith('-')) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else if (token === '-h') {
      flags.help = true;
    } else if (token === '-v') {
      flags.version = true;
    } else {
      positionals.push(token);
    }
  }
  return { flags, positionals };
}

function splitCsv(val) {
  if (!val || typeof val !== 'string') return [];
  return val
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function main() {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.length === 0 || rawArgs[0] === '--help' || rawArgs[0] === '-h') {
    printHelp(process.stdout);
    process.exit(0);
  }
  if (rawArgs[0] === '--version' || rawArgs[0] === '-v') {
    process.stdout.write(`${pkg.version}\n`);
    process.exit(0);
  }

  const [command, ...rest] = rawArgs;
  const { flags, positionals } = parseFlags(rest);

  try {
    if (command === 'hook') {
      runHookFromStdin(typeof flags.config === 'string' ? flags.config : null);
      process.exit(0);
    }

    if (command === 'gate') {
      if (typeof flags.config !== 'string') {
        console.error('Error: gate requires --config <file>');
        process.exit(2);
      }
      const configPath = path.resolve(flags.config);
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const gateCfg = parsed.gate ?? parsed;
      const result = runCompactGate({
        stages: gateCfg.stages ?? [],
        cwd: path.dirname(configPath),
        quick: Boolean(flags.quick),
        skip: splitCsv(flags.skip),
        verbose: Boolean(flags.verbose),
        logDir: gateCfg.logDir ?? '.hookclamp-logs',
        tailLines: gateCfg.tailLines ?? 30,
        continueOnError: Boolean(flags['continue-on-error']),
      });
      if (flags.json) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        if (result.output) process.stdout.write(`${result.output}\n`);
        process.stdout.write(
          `RESULT: ${result.ok ? 'PASS' : 'FAIL'} (raw=${result.rawChars} chars, compact=${result.compactChars} chars, saved=${result.reductionPct}%)\n`
        );
      }
      process.exit(result.ok ? 0 : 1);
    }

    if (command === 'doc-check') {
      if (typeof flags.config !== 'string') {
        console.error('Error: doc-check requires --config <file>');
        process.exit(2);
      }
      const configPath = path.resolve(flags.config);
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      const result = runDocParity(parsed.docs ?? parsed, path.dirname(configPath));
      if (flags.json) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else if (result.ok) {
        process.stdout.write(`PASS: ${result.checkedFiles} file(s) checked, 0 doc issues.\n`);
      } else {
        for (const issue of result.issues) {
          process.stderr.write(`[${issue.type}] ${issue.file}: ${issue.message}\n`);
        }
        process.stderr.write(`FAIL: ${result.issues.length} doc issue(s) across ${result.checkedFiles} file(s).\n`);
      }
      process.exit(result.ok ? 0 : 1);
    }

    if (command === 'scan') {
      const targetDir = positionals[0] ?? '.';
      const policy = {
        excludeDirs: flags.exclude ? splitCsv(flags.exclude) : undefined,
        forbiddenTokens: flags.tokens ? splitCsv(flags.tokens) : [],
        forbiddenBasenames: flags.basenames ? splitCsv(flags.basenames) : [],
        failOnAbsolutePaths: Boolean(flags['fail-on-abs-paths']),
      };
      const result = scanDirectoryForLeaks(targetDir, policy);
      if (flags.json) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else if (result.ok) {
        process.stdout.write(`PASS: ${result.scannedFiles} file(s) scanned, 0 leaks found.\n`);
      } else {
        for (const f of result.findings) {
          process.stderr.write(`[${f.type}] ${f.file}${f.line ? `:${f.line}` : ''}: ${f.message}\n`);
        }
        process.stderr.write(`FAIL: ${result.findings.length} finding(s) across ${result.scannedFiles} file(s).\n`);
      }
      process.exit(result.ok ? 0 : 1);
    }

    if (command === 'export') {
      if (typeof flags.config !== 'string') {
        console.error('Error: export requires --config <file>');
        process.exit(2);
      }
      const result = runOpenCoreExport(flags.config, {
        dryRun: Boolean(flags['dry-run']),
        checkOnly: Boolean(flags['check-only']),
        verifyBuild: Boolean(flags['verify-build']),
      });
      if (flags.json) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else if (result.ok) {
        process.stdout.write(
          `PASS (${result.mode}): exported=${result.exportedFiles}, replaced=${result.replacedFiles}, leaks=0\n`
        );
      } else {
        if (result.scan && !result.scan.ok) {
          for (const f of result.scan.findings) {
            process.stderr.write(`[${f.type}] ${f.file}${f.line ? `:${f.line}` : ''}: ${f.message}\n`);
          }
        }
        if (result.verification && !result.verification.ok) {
          process.stderr.write(`${result.verification.output}\n`);
        }
        process.stderr.write(`FAIL (${result.mode}): export rejected.\n`);
      }
      process.exit(result.ok ? 0 : 1);
    }

    if (command === 'validate-skills') {
      const targetDir = positionals[0] ?? './skills';
      const result = validateSkillsDirectory(targetDir);
      if (flags.json) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else if (result.ok) {
        process.stdout.write(`PASS: ${result.skills.length} skill(s) validated.\n`);
      } else {
        for (const issue of result.issues) {
          process.stderr.write(`[skill] ${issue.file}: ${issue.message}\n`);
        }
        process.stderr.write(`FAIL: ${result.issues.length} skill issue(s).\n`);
      }
      process.exit(result.ok ? 0 : 1);
    }

    if (command === 'init') {
      const result = initHookclamp({
        dir: typeof flags.dir === 'string' ? flags.dir : '.',
        runtime: typeof flags.runtime === 'string' ? flags.runtime : 'both',
        force: Boolean(flags.force),
      });
      if (flags.json) {
        process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
      } else {
        process.stdout.write(
          `INIT OK: wrote=[${result.written.join(', ')}] skipped=[${result.skipped.join(', ')}]\n`
        );
      }
      process.exit(0);
    }

    console.error(`Unknown command: ${command}`);
    printHelp(process.stderr);
    process.exit(2);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

main();
