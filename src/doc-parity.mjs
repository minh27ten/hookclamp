import fs from 'node:fs';
import path from 'node:path';

export function slugifyHeading(text) {
  return String(text ?? '')
    .trim()
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function stripCodeBlocksAndInlineCode(markdown) {
  const withoutFences = String(markdown ?? '').replace(/```[\s\S]*?```/g, '');
  return withoutFences.replace(/`[^`\n]+`/g, '');
}

export function extractHeadings(markdown) {
  const clean = String(markdown ?? '').replace(/```[\s\S]*?```/g, '');
  const slugs = new Set();
  const counts = new Map();
  for (const line of clean.split('\n')) {
    const match = /^#{1,6}\s+(.+?)\s*$/.exec(line);
    if (!match) continue;
    const base = slugifyHeading(match[1]);
    if (!base) continue;
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    slugs.add(seen === 0 ? base : `${base}-${seen}`);
  }
  return slugs;
}

export function extractMarkdownLinks(markdown) {
  const cleaned = stripCodeBlocksAndInlineCode(markdown);
  const links = [];
  const re = /(?<!!)\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  let match;
  while ((match = re.exec(cleaned)) !== null) {
    links.push(match[1]);
  }
  return links;
}

function collectFiles(rootDir, excludeDirs) {
  const results = [];
  const excludeSet = new Set(excludeDirs);

  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (excludeSet.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        results.push(fullPath);
      }
    }
  }

  walk(rootDir);
  return results;
}

function isExternalHref(href) {
  return /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(href);
}

export function runDocParity(config = {}, baseDir = process.cwd()) {
  const rootDir = path.resolve(baseDir, config.rootDir ?? '.');
  const lfExtensions = new Set(
    (config.lfCheckExtensions ?? ['.md', '.mjs', '.json']).map((e) => e.toLowerCase())
  );
  const excludeDirs = config.excludeDirs ?? ['node_modules', '.git', '.hookclamp-logs'];
  const checkLocalLinks = config.checkLocalLinks !== false;
  const gitignoreRequired = Array.isArray(config.gitignoreRequired) ? config.gitignoreRequired : [];
  const versionSync = config.versionSync ?? null;

  const issues = [];
  const files = collectFiles(rootDir, excludeDirs);
  const headingCache = new Map();

  function getHeadingsForFile(absPath) {
    if (!headingCache.has(absPath)) {
      headingCache.set(absPath, extractHeadings(fs.readFileSync(absPath, 'utf8')));
    }
    return headingCache.get(absPath);
  }

  for (const absPath of files) {
    const relPath = path.relative(rootDir, absPath).replace(/\\/g, '/');
    const ext = path.extname(absPath).toLowerCase();
    const shouldCheckLf = lfExtensions.has(ext);
    const shouldCheckLinks = checkLocalLinks && ext === '.md';
    if (!shouldCheckLf && !shouldCheckLinks) continue;

    const raw = fs.readFileSync(absPath, 'utf8');
    if (shouldCheckLf && /\r/.test(raw)) {
      issues.push({
        type: 'eol',
        file: relPath,
        message: 'Non-LF line ending detected (expected LF only).',
      });
    }

    if (shouldCheckLinks) {
      const links = extractMarkdownLinks(raw);
      for (const href of links) {
        if (isExternalHref(href)) continue;
        const hashIdx = href.indexOf('#');
        const pathPart = hashIdx === -1 ? href : href.slice(0, hashIdx);
        const anchorPart = hashIdx === -1 ? '' : decodeURIComponent(href.slice(hashIdx + 1));

        let targetAbs;
        if (!pathPart) {
          targetAbs = absPath;
        } else {
          const decodedPath = decodeURIComponent(pathPart);
          targetAbs = path.resolve(path.dirname(absPath), decodedPath);
          if (!fs.existsSync(targetAbs)) {
            issues.push({
              type: 'broken-link',
              file: relPath,
              message: `Broken local link: "${href}"`,
            });
            continue;
          }
        }

        if (anchorPart && targetAbs.toLowerCase().endsWith('.md')) {
          const slugs = getHeadingsForFile(targetAbs);
          if (!slugs.has(anchorPart.toLowerCase())) {
            issues.push({
              type: 'broken-anchor',
              file: relPath,
              message: `Broken heading anchor "${href}" (missing "#${anchorPart}")`,
            });
          }
        }
      }
    }
  }

  if (gitignoreRequired.length > 0) {
    const giPath = path.join(rootDir, '.gitignore');
    if (!fs.existsSync(giPath)) {
      issues.push({
        type: 'gitignore',
        file: '.gitignore',
        message: 'Missing .gitignore file required by policy.',
      });
    } else {
      const giLines = new Set(
        fs
          .readFileSync(giPath, 'utf8')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('#'))
      );
      for (const required of gitignoreRequired) {
        if (!giLines.has(required)) {
          issues.push({
            type: 'gitignore',
            file: '.gitignore',
            message: `Missing required .gitignore entry: "${required}"`,
          });
        }
      }
    }
  }

  if (versionSync && versionSync.sourcePackageJson) {
    const pkgPath = path.resolve(rootDir, versionSync.sourcePackageJson);
    if (!fs.existsSync(pkgPath)) {
      issues.push({
        type: 'version-sync',
        file: versionSync.sourcePackageJson,
        message: `Missing version source package.json: ${versionSync.sourcePackageJson}`,
      });
    } else {
      const expected = String(JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version ?? '');
      for (const target of versionSync.targets ?? []) {
        const targetPath = path.resolve(rootDir, target.file);
        if (!fs.existsSync(targetPath)) {
          issues.push({
            type: 'version-sync',
            file: target.file,
            message: `Missing version-sync target file: ${target.file}`,
          });
          continue;
        }
        const content = fs.readFileSync(targetPath, 'utf8');
        const re = new RegExp(target.pattern);
        const match = re.exec(content);
        if (!match) {
          issues.push({
            type: 'version-sync',
            file: target.file,
            message: `Pattern "${target.pattern}" not found in ${target.file}`,
          });
        } else {
          const actual = match[1] ?? match[0];
          if (actual !== expected) {
            issues.push({
              type: 'version-sync',
              file: target.file,
              message: `Version mismatch in ${target.file}: found "${actual}", expected "${expected}"`,
            });
          }
        }
      }
    }
  }

  return {
    ok: issues.length === 0,
    checkedFiles: files.length,
    issues,
  };
}
