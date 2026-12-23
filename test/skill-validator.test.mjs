import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateSkillsDirectory } from '../src/skill-validator.mjs';

const tempDirs = [];

function makeTempDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ag-skill-'));
  tempDirs.push(dir);
  return dir;
}

after(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('skill-validator', () => {
  it('validates the repository skills directory cleanly', () => {
    const skillsDir = path.resolve(import.meta.dirname, '..', 'skills');
    const res = validateSkillsDirectory(skillsDir);
    assert.equal(res.ok, true, JSON.stringify(res.issues));
    assert.equal(res.skills.length, 3);
  });

  it('rejects bad names, directory mismatches, missing descriptions, and broken links', () => {
    const root = makeTempDir();
    fs.mkdirSync(path.join(root, 'alpha-skill'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'alpha-skill', 'SKILL.md'),
      [
        '---',
        'name: wrong-name',
        'description: ""',
        '---',
        '',
        '# Alpha Skill',
        'See [missing](references/nope.md).',
      ].join('\n') + '\n',
      'utf8'
    );

    fs.mkdirSync(path.join(root, 'Bad_Case'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'Bad_Case', 'SKILL.md'),
      [
        '---',
        'name: Bad_Case',
        'description: Valid description',
        '---',
        '',
        '# Bad Case',
      ].join('\n') + '\n',
      'utf8'
    );

    const res = validateSkillsDirectory(root);
    assert.equal(res.ok, false);
    const messages = res.issues.map((i) => i.message).join('\n');
    assert.match(messages, /must match parent directory/);
    assert.match(messages, /Invalid description length/);
    assert.match(messages, /Broken local link/);
    assert.match(messages, /Invalid skill name "Bad_Case"/);
  });
});
