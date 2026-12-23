import fs from 'node:fs';
import path from 'node:path';
import { extractMarkdownLinks } from './doc-parity.mjs';

const SKILL_NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function parseSkillFrontmatter(content) {
  const normalized = String(content ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!normalized.startsWith('---\n')) {
    return { ok: false, error: 'Missing opening YAML frontmatter delimiter "---".', data: {}, body: normalized };
  }
  const endIdx = normalized.indexOf('\n---\n', 4);
  if (endIdx === -1) {
    return { ok: false, error: 'Missing closing YAML frontmatter delimiter "---".', data: {}, body: normalized };
  }
  const rawYaml = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 5);
  const data = {};
  let currentMapKey = null;

  for (const line of rawYaml.split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const nested = /^\s{2,}([a-zA-Z0-9_-]+):\s*(.*)$/.exec(line);
    if (nested && currentMapKey) {
      data[currentMapKey][nested[1]] = nested[2].trim().replace(/^["']|["']$/g, '');
      continue;
    }
    const top = /^([a-zA-Z0-9_-]+):\s*(.*)$/.exec(line);
    if (top) {
      const key = top[1];
      const val = top[2].trim();
      if (!val) {
        data[key] = {};
        currentMapKey = key;
      } else {
        data[key] = val.replace(/^["']|["']$/g, '');
        currentMapKey = null;
      }
    }
  }

  return { ok: true, error: '', data, body };
}

function findSkillFiles(skillsRoot, maxDepth = 3) {
  const found = [];

  function walk(dir, depth) {
    if (depth > maxDepth) return;
    const candidate = path.join(dir, 'SKILL.md');
    if (depth >= 1 && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      found.push(candidate);
      return;
    }
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name === '.git') continue;
      walk(path.join(dir, entry.name), depth + 1);
    }
  }

  walk(skillsRoot, 0);
  return found.sort();
}

export function validateSkillsDirectory(skillsDir = './skills') {
  const absRoot = path.resolve(skillsDir);
  if (!fs.existsSync(absRoot)) {
    return {
      ok: false,
      skills: [],
      issues: [{ file: skillsDir, message: `Skills directory not found: ${absRoot}` }],
    };
  }

  const skillFiles = findSkillFiles(absRoot, 3);
  const issues = [];
  const skills = [];

  if (skillFiles.length === 0) {
    issues.push({ file: skillsDir, message: 'No SKILL.md files found (max depth 3).' });
  }

  for (const skillFile of skillFiles) {
    const relPath = path.relative(absRoot, skillFile).replace(/\\/g, '/');
    const dirName = path.basename(path.dirname(skillFile));
    const raw = fs.readFileSync(skillFile, 'utf8');

    if (/\r/.test(raw)) {
      issues.push({ file: relPath, message: 'Non-LF line ending detected in SKILL.md.' });
    }

    const parsed = parseSkillFrontmatter(raw);
    if (!parsed.ok) {
      issues.push({ file: relPath, message: parsed.error });
      continue;
    }

    const { data, body } = parsed;
    const name = String(data.name ?? '');
    const description = String(data.description ?? '');
    const compatibility = data.compatibility ? String(data.compatibility) : '';

    if (!name || name.length > 64 || !SKILL_NAME_RE.test(name)) {
      issues.push({
        file: relPath,
        message: `Invalid skill name "${name}" (must match /^[a-z0-9]+(-[a-z0-9]+)*$/, <= 64 chars).`,
      });
    } else if (name !== dirName) {
      issues.push({
        file: relPath,
        message: `Skill name "${name}" must match parent directory "${dirName}".`,
      });
    }

    if (!description || description.length > 1024) {
      issues.push({
        file: relPath,
        message: `Invalid description length (${description.length}; expected 1..1024 chars).`,
      });
    }

    if (compatibility.length > 500) {
      issues.push({
        file: relPath,
        message: `Compatibility field exceeds 500 chars (${compatibility.length}).`,
      });
    }

    if (!body.trim() || !/^#\s+\S+/m.test(body)) {
      issues.push({
        file: relPath,
        message: 'SKILL.md body must contain a non-empty Markdown heading and instructions.',
      });
    }

    for (const href of extractMarkdownLinks(body)) {
      if (/^(?:https?:|mailto:|#)/i.test(href)) continue;
      const targetPart = href.split('#')[0];
      if (!targetPart) continue;
      const targetAbs = path.resolve(path.dirname(skillFile), decodeURIComponent(targetPart));
      if (!fs.existsSync(targetAbs)) {
        issues.push({
          file: relPath,
          message: `Broken local link inside SKILL.md: "${href}"`,
        });
      }
    }

    skills.push({
      name,
      dir: dirName,
      file: relPath,
      descriptionLength: description.length,
    });
  }

  return {
    ok: issues.length === 0,
    skills,
    issues,
  };
}
