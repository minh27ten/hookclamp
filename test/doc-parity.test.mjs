import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  extractHeadings,
  extractMarkdownLinks,
  runDocParity,
  slugifyHeading,
} from '../src/doc-parity.mjs';

const tempDirs = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-doc-'));
  tempDirs.push(dir);
  return dir;
}

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('doc-parity', () => {
  it('slugifies headings and ignores links inside code blocks/spans', () => {
    assert.equal(slugifyHeading('1. Quick Start & Setup'), '1-quick-start-setup');
    const md = [
      '# Overview',
      'See [valid](guide.md#usage-notes) and `[ignored](missing.md)`.',
      '```md',
      '[fenced](also-missing.md)',
      '```',
    ].join('\n');
    assert.deepEqual(extractMarkdownLinks(md), ['guide.md#usage-notes']);
    assert.equal(extractHeadings('# Usage Notes\n## Sub\n').has('usage-notes'), true);
  });

  it('passes clean LF docs with valid links, anchors, gitignore, and version sync', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n.hookclamp-logs/\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'package.json'), '{"version":"1.2.3"}\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'guide.md'), '# Guide\n\n## Usage Notes\nReady.\n', 'utf8');
    fs.writeFileSync(
      path.join(dir, 'README.md'),
      '# Demo\n\nversion: 1.2.3\n\nRead [the guide](guide.md#usage-notes).\n',
      'utf8'
    );

    const res = runDocParity(
      {
        lfCheckExtensions: ['.md', '.json'],
        checkLocalLinks: true,
        gitignoreRequired: ['node_modules/', '.hookclamp-logs/'],
        versionSync: {
          sourcePackageJson: 'package.json',
          targets: [{ file: 'README.md', pattern: 'version:\\s*([0-9]+\\.[0-9]+\\.[0-9]+)' }],
        },
      },
      dir
    );
    assert.equal(res.ok, true);
    assert.equal(res.issues.length, 0);
  });

  it('flags CRLF, broken links, broken anchors, missing gitignore entries, and version drift', () => {
    const dir = makeTempDir();
    fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules/\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'package.json'), '{"version":"2.0.0"}\n', 'utf8');
    fs.writeFileSync(path.join(dir, 'guide.md'), '# Guide\n', 'utf8');
    fs.writeFileSync(
      path.join(dir, 'README.md'),
      '# Demo\r\nversion: 1.0.0\n[bad](nope.md)\n[bad-anchor](guide.md#missing)\n',
      'utf8'
    );

    const res = runDocParity(
      {
        lfCheckExtensions: ['.md', '.json'],
        checkLocalLinks: true,
        gitignoreRequired: ['node_modules/', '.hookclamp-logs/'],
        versionSync: {
          sourcePackageJson: 'package.json',
          targets: [{ file: 'README.md', pattern: 'version:\\s*([0-9]+\\.[0-9]+\\.[0-9]+)' }],
        },
      },
      dir
    );
    assert.equal(res.ok, false);
    const types = new Set(res.issues.map((i) => i.type));
    assert.equal(types.has('eol'), true);
    assert.equal(types.has('broken-link'), true);
    assert.equal(types.has('broken-anchor'), true);
    assert.equal(types.has('gitignore'), true);
    assert.equal(types.has('version-sync'), true);
  });
});
