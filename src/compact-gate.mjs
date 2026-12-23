import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export function stripAnsi(text) {
  return String(text ?? '')
    .replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
}

function timestampSlug() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function extractSummary(text, pattern) {
  if (!pattern) return '';
  const re = new RegExp(pattern, 'm');
  const match = re.exec(text);
  return match ? match[0].trim().replace(/\s+/g, ' ') : '';
}

function tailText(text, maxLines) {
  const lines = String(text ?? '').split('\n');
  if (lines.length <= maxLines) return lines.join('\n');
  return lines.slice(-maxLines).join('\n');
}

export function runCompactGate(options = {}) {
  const {
    stages = [],
    cwd = process.cwd(),
    quick = false,
    skip = [],
    verbose = false,
    logDir = '.hookclamp-logs',
    tailLines = 30,
    continueOnError = false,
  } = options;

  const skipSet = skip instanceof Set ? skip : new Set(skip);
  const absLogDir = path.resolve(cwd, logDir);
  const lines = [];
  const results = [];
  let rawChars = 0;
  let passed = true;

  for (const stage of stages) {
    if (skipSet.has(stage.id)) {
      const msg = `[SKIP] ${stage.id} (excluded by --skip)`;
      lines.push(msg);
      results.push({ id: stage.id, status: 'skip', exitCode: 0, durationMs: 0, logPath: null });
      continue;
    }
    if (quick && stage.quick === false) {
      const msg = `[SKIP] ${stage.id} (excluded by --quick)`;
      lines.push(msg);
      results.push({ id: stage.id, status: 'skip', exitCode: 0, durationMs: 0, logPath: null });
      continue;
    }

    const stageCwd = stage.cwd ? path.resolve(cwd, stage.cwd) : cwd;
    const startMs = Date.now();
    const res = spawnSync(stage.cmd, {
      cwd: stageCwd,
      shell: true,
      encoding: 'utf8',
      maxBuffer: 20 * 1024 * 1024,
    });
    const durationMs = Date.now() - startMs;
    const exitCode = typeof res.status === 'number' ? res.status : 1;
    const combinedRaw = stripAnsi(`${res.stdout ?? ''}${res.stderr ?? ''}`);
    rawChars += combinedRaw.length;

    if (exitCode === 0) {
      const metric = extractSummary(combinedRaw, stage.summaryPattern);
      const line = metric
        ? `[PASS] ${stage.id} (${durationMs}ms) :: ${metric}`
        : `[PASS] ${stage.id} (${durationMs}ms)`;
      lines.push(line);
      if (verbose && combinedRaw.trim()) {
        lines.push(combinedRaw.trimEnd());
      }
      results.push({
        id: stage.id,
        status: 'pass',
        exitCode: 0,
        durationMs,
        summary: metric,
        logPath: null,
      });
    } else {
      passed = false;
      fs.mkdirSync(absLogDir, { recursive: true });
      const logFileName = `${stage.id}-${timestampSlug()}.log`;
      const absLogPath = path.join(absLogDir, logFileName);
      const logBody = [
        `stage: ${stage.id}`,
        `cmd: ${stage.cmd}`,
        `cwd: ${stageCwd}`,
        `exitCode: ${exitCode}`,
        `durationMs: ${durationMs}`,
        '--- output ---',
        combinedRaw,
      ].join('\n');
      fs.writeFileSync(absLogPath, logBody, 'utf8');
      const relLogPath = path.relative(cwd, absLogPath).replace(/\\/g, '/');
      lines.push(`[FAIL] ${stage.id} (exit=${exitCode}, ${durationMs}ms) -> ${relLogPath}`);
      const snippet = verbose ? combinedRaw.trimEnd() : tailText(combinedRaw.trimEnd(), tailLines);
      if (snippet) {
        lines.push(snippet);
      }
      results.push({
        id: stage.id,
        status: 'fail',
        exitCode,
        durationMs,
        logPath: relLogPath,
      });
      if (!continueOnError) {
        break;
      }
    }
  }

  const compactOutput = lines.join('\n');
  const compactChars = compactOutput.length;
  const reductionPct =
    rawChars > 0 ? Math.max(0, Math.round(((rawChars - compactChars) / rawChars) * 1000) / 10) : 0;

  return {
    ok: passed,
    results,
    rawChars,
    compactChars,
    reductionPct,
    output: compactOutput,
  };
}
