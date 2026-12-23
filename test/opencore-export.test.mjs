import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runOpenCoreExport } from '../src/opencore-export.mjs';

const tempDirs = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-export-'));
  tempDirs.push(dir);
  return dir;
}

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function buildFixtureWorkspace() {
  const root = makeTempDir();
  const src = path.join(root, 'acme-monorepo');
  const target = path.join(root, 'acme-core');
  fs.mkdirSync(path.join(src, 'src', 'core'), { recursive: true });
  fs.mkdirSync(path.join(src, 'src', 'pro'), { recursive: true });
  fs.mkdirSync(path.join(src, 'src', 'stubs'), { recursive: true });
  fs.mkdirSync(path.join(target, '.git'), { recursive: true });

  fs.writeFileSync(path.join(target, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8');
  fs.writeFileSync(path.join(target, 'stale.txt'), 'remove me\n', 'utf8');

  fs.writeFileSync(
    path.join(src, 'package.json'),
    JSON.stringify(
      {
        name: 'acme-core',
        version: '1.0.0',
        private: true,
        type: 'module',
        scripts: {
          test: 'node -e "import(\'./src/core/app.mjs\').then(m => { if (m.mode !== \'public\') process.exit(1); })"',
          'release:private': 'echo secret',
        },
      },
      null,
      2
    ) + '\n',
    'utf8'
  );
  fs.writeFileSync(path.join(src, 'AGENTS.md'), 'private agent guide\n', 'utf8');
  fs.writeFileSync(
    path.join(src, 'src', 'core', 'app.mjs'),
    "import { featureMode } from '../pro/index.mjs';\nexport const mode = featureMode();\n",
    'utf8'
  );
  fs.writeFileSync(
    path.join(src, 'src', 'pro', 'index.mjs'),
    "export const featureMode = () => 'ACME_PRIVATE_VALUE';\n",
    'utf8'
  );
  fs.writeFileSync(
    path.join(src, 'src', 'stubs', 'pro-disabled.mjs'),
    "export const featureMode = () => 'public';\n",
    'utf8'
  );

  const configPath = path.join(root, 'opencore.config.json');
  const config = {
    sourceDir: './acme-monorepo',
    targetDir: './acme-core',
    excludePaths: ['src/pro', 'AGENTS.md'],
    replacements: [{ from: 'src/stubs/pro-disabled.mjs', to: 'src/pro/index.mjs' }],
    stripPackageScripts: ['release:private'],
    stripPackageFields: ['private'],
    leakPolicy: {
      excludeDirs: ['.git', 'node_modules'],
      forbiddenBasenames: ['AGENTS.md'],
      forbiddenTokens: ['ACME_PRIVATE_VALUE', 'acme-monorepo'],
      failOnAbsolutePaths: true,
    },
    verifyCommands: [{ id: 'verify-public', cmd: 'npm test' }],
  };
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', 'utf8');
  return { root, src, target, configPath };
}

describe('opencore-export', () => {
  it('supports dry-run without mutating target directory', () => {
    const { target, configPath } = buildFixtureWorkspace();
    const res = runOpenCoreExport(configPath, { dryRun: true });
    assert.equal(res.ok, true);
    assert.equal(res.mode, 'dry-run');
    assert.equal(fs.existsSync(path.join(target, 'stale.txt')), true);
    assert.equal(fs.existsSync(path.join(target, 'package.json')), false);
  });

  it('exports clean repo, preserves .git, strips scripts/fields, swaps stub, and verifies build', () => {
    const { target, configPath } = buildFixtureWorkspace();
    const res = runOpenCoreExport(configPath, { verifyBuild: true });
    assert.equal(res.ok, true);
    assert.equal(res.scan.ok, true);
    assert.equal(res.verification.ok, true);
    assert.equal(fs.existsSync(path.join(target, '.git', 'HEAD')), true);
    assert.equal(fs.existsSync(path.join(target, 'stale.txt')), false);
    assert.equal(fs.existsSync(path.join(target, 'AGENTS.md')), false);

    const exportedPkg = JSON.parse(fs.readFileSync(path.join(target, 'package.json'), 'utf8'));
    assert.equal('private' in exportedPkg, false);
    assert.equal('release:private' in exportedPkg.scripts, false);
  });

  it('fails closed on leaked forbidden tokens and machine-specific absolute paths', () => {
    const { src, configPath } = buildFixtureWorkspace();
    const leakedWinPath = 'C:' + '\\' + 'Users' + '\\' + 'alice' + '\\' + 'secret.txt';
    const escapedUrl = 'http:' + '\\' + '/' + '\\' + '/' + 'www.example.com';
    fs.writeFileSync(
      path.join(src, 'README.md'),
      `Safe regex ${escapedUrl}\nLeak token ACME_PRIVATE_VALUE and path ${leakedWinPath}\n`,
      'utf8'
    );
    const res = runOpenCoreExport(configPath, { verifyBuild: true });
    assert.equal(res.ok, false);
    assert.equal(res.scan.ok, false);
    assert.equal(res.verification, null);
    const types = new Set(res.scan.findings.map((f) => f.type));
    assert.equal(types.has('forbidden-token'), true);
    assert.equal(types.has('absolute-path'), true);
    assert.equal(res.scan.findings.filter((f) => f.type === 'absolute-path').length, 1);
    assert.equal(res.scan.findings.find((f) => f.type === 'absolute-path').match, leakedWinPath);
  });
});
