import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCompactGate, stripAnsi } from '../src/compact-gate.mjs';

const tempDirs = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-compact-'));
  tempDirs.push(dir);
  return dir;
}

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('compact-gate', () => {
  it('strips ANSI sequences and CRLF endings', () => {
    const cleaned = stripAnsi('\u001b[32mPASS\u001b[0m\r\nline2\rline3');
    assert.equal(cleaned, 'PASS\nline2\nline3');
  });

  it('compacts noisy passing output and reports reduction percentage', () => {
    const cwd = makeTempDir();
    const noisyCmd = `node -e "for (let i = 0; i < 60; i++) console.log('noise line ' + i); console.log('TOTAL: 42 ok');"`;
    const result = runCompactGate({
      cwd,
      stages: [{ id: 'noisy', cmd: noisyCmd, quick: true, summaryPattern: 'TOTAL:\\s*\\d+\\s*ok' }],
    });
    assert.equal(result.ok, true);
    assert.match(result.output, /\[PASS\] noisy \(\d+ms\) :: TOTAL: 42 ok/);
    assert.ok(result.rawChars > result.compactChars);
    assert.ok(result.reductionPct > 80);
  });

  it('honors quick and skip options', () => {
    const cwd = makeTempDir();
    const result = runCompactGate({
      cwd,
      quick: true,
      skip: ['skipped-stage'],
      stages: [
        { id: 'skipped-stage', cmd: 'node -e "process.exit(1)"', quick: true },
        { id: 'slow-stage', cmd: 'node -e "process.exit(1)"', quick: false },
        { id: 'fast-stage', cmd: 'node -e "console.log(1)"', quick: true },
      ],
    });
    assert.equal(result.ok, true);
    assert.match(result.output, /\[SKIP\] skipped-stage/);
    assert.match(result.output, /\[SKIP\] slow-stage/);
    assert.match(result.output, /\[PASS\] fast-stage/);
  });

  it('offloads full failure logs to disk and returns truncated tail', () => {
    const cwd = makeTempDir();
    const failCmd = `node -e "for (let i = 1; i <= 50; i++) console.log('errline-' + i); process.exit(2);"`;
    const result = runCompactGate({
      cwd,
      logDir: '.logs',
      tailLines: 5,
      stages: [{ id: 'boom', cmd: failCmd, quick: true }],
    });
    assert.equal(result.ok, false);
    assert.equal(result.results[0].exitCode, 2);
    assert.ok(result.results[0].logPath);
    const absLog = path.join(cwd, result.results[0].logPath);
    assert.equal(fs.existsSync(absLog), true);
    const logContent = fs.readFileSync(absLog, 'utf8');
    assert.match(logContent, /errline-1\n/);
    assert.match(logContent, /errline-50/);
    assert.doesNotMatch(result.output, /errline-1\n/);
    assert.match(result.output, /errline-50/);
  });
});
