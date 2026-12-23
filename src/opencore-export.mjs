import fs from 'node:fs';
import path from 'node:path';
import { runCompactGate } from './compact-gate.mjs';
import { scanDirectoryForLeaks } from './leak-scan.mjs';

function toLf(text) {
  return String(text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function normalizeRel(p) {
  return String(p ?? '')
    .replace(/\\/g, '/')
    .replace(/^\.\//, '')
    .replace(/\/+$/, '');
}

function shouldExclude(relPosix, excludePatterns) {
  const lower = relPosix.toLowerCase();
  const base = path.posix.basename(lower);
  for (const raw of excludePatterns) {
    const pat = normalizeRel(raw).toLowerCase();
    if (!pat) continue;
    if (lower === pat || lower.startsWith(`${pat}/`) || base === pat) {
      return true;
    }
  }
  return false;
}

function collectSourceFiles(sourceDir, excludePatterns) {
  const files = [];

  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      const relPosix = path.relative(sourceDir, fullPath).replace(/\\/g, '/');
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      if (shouldExclude(relPosix, excludePatterns)) continue;
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile()) {
        files.push(relPosix);
      }
    }
  }

  walk(sourceDir);
  return files.sort();
}

function removeStaleEntriesPreserveGit(targetDir) {
  if (!fs.existsSync(targetDir)) return;
  for (const entry of fs.readdirSync(targetDir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules') continue;
    fs.rmSync(path.join(targetDir, entry.name), { recursive: true, force: true });
  }
}

export function runOpenCoreExport(configPath, options = {}) {
  const absConfigPath = path.resolve(configPath);
  if (!fs.existsSync(absConfigPath)) {
    throw new Error(`Export config not found: ${absConfigPath}`);
  }
  const configDir = path.dirname(absConfigPath);
  const config = JSON.parse(fs.readFileSync(absConfigPath, 'utf8'));

  const sourceDir = path.resolve(configDir, config.sourceDir ?? '.');
  const targetDir = path.resolve(configDir, config.targetDir ?? './public-export');
  const excludePaths = Array.isArray(config.excludePaths) ? config.excludePaths : [];
  const replacements = Array.isArray(config.replacements) ? config.replacements : [];
  const stripPackageScripts = Array.isArray(config.stripPackageScripts)
    ? config.stripPackageScripts
    : [];
  const stripPackageFields = Array.isArray(config.stripPackageFields)
    ? config.stripPackageFields
    : [];
  const verifyCommands = Array.isArray(config.verifyCommands) ? config.verifyCommands : [];
  const leakPolicy = {
    ...(config.leakPolicy ?? {}),
    disallowedPackageScripts: Array.from(
      new Set([
        ...(config.leakPolicy?.disallowedPackageScripts ?? []),
        ...stripPackageScripts,
      ])
    ),
  };

  const dryRun = Boolean(options.dryRun);
  const checkOnly = Boolean(options.checkOnly);
  const verifyBuild = Boolean(options.verifyBuild);

  if (checkOnly) {
    const scan = scanDirectoryForLeaks(targetDir, leakPolicy);
    return {
      ok: scan.ok,
      mode: 'check-only',
      sourceDir,
      targetDir,
      exportedFiles: 0,
      replacedFiles: 0,
      scan,
      verification: null,
    };
  }

  if (!fs.existsSync(sourceDir)) {
    throw new Error(`Source directory does not exist: ${sourceDir}`);
  }

  const filesToCopy = collectSourceFiles(sourceDir, excludePaths);
  const replacementMap = new Map(
    replacements.map((item) => [normalizeRel(item.from), normalizeRel(item.to)])
  );
  const plannedWrites = [];
  const replacedTargets = new Set();

  for (const relPosix of filesToCopy) {
    if (replacementMap.has(relPosix)) continue;
    plannedWrites.push({
      src: path.join(sourceDir, relPosix),
      destRel: relPosix,
      kind: 'copy',
    });
  }

  for (const item of replacements) {
    const srcRel = normalizeRel(item.from);
    const destRel = normalizeRel(item.to);
    const absSrc = path.join(sourceDir, srcRel);
    if (!fs.existsSync(absSrc)) {
      throw new Error(`Replacement source missing: ${srcRel}`);
    }
    const existingIdx = plannedWrites.findIndex((w) => w.destRel === destRel);
    if (existingIdx !== -1) {
      plannedWrites.splice(existingIdx, 1);
    }
    plannedWrites.push({ src: absSrc, destRel, kind: 'replace' });
    replacedTargets.add(destRel);
  }

  if (dryRun) {
    return {
      ok: true,
      mode: 'dry-run',
      sourceDir,
      targetDir,
      exportedFiles: plannedWrites.length,
      replacedFiles: replacedTargets.size,
      planned: plannedWrites.map((w) => ({ dest: w.destRel, kind: w.kind })),
      scan: null,
      verification: null,
    };
  }

  fs.mkdirSync(targetDir, { recursive: true });
  removeStaleEntriesPreserveGit(targetDir);

  for (const entry of plannedWrites) {
    const destAbs = path.join(targetDir, entry.destRel);
    fs.mkdirSync(path.dirname(destAbs), { recursive: true });
    if (entry.destRel === 'package.json') {
      const pkg = JSON.parse(fs.readFileSync(entry.src, 'utf8'));
      if (pkg.scripts && typeof pkg.scripts === 'object') {
        for (const name of stripPackageScripts) {
          delete pkg.scripts[name];
        }
      }
      for (const field of stripPackageFields) {
        delete pkg[field];
      }
      fs.writeFileSync(destAbs, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
    } else {
      const ext = path.extname(entry.destRel).toLowerCase();
      if (['.md', '.mjs', '.js', '.ts', '.tsx', '.json', '.css', '.html', '.txt', '.svg'].includes(ext)) {
        const text = toLf(fs.readFileSync(entry.src, 'utf8'));
        fs.writeFileSync(destAbs, text, 'utf8');
      } else {
        fs.copyFileSync(entry.src, destAbs);
      }
    }
  }

  const scan = scanDirectoryForLeaks(targetDir, leakPolicy);
  if (!scan.ok) {
    return {
      ok: false,
      mode: 'export',
      sourceDir,
      targetDir,
      exportedFiles: plannedWrites.length,
      replacedFiles: replacedTargets.size,
      scan,
      verification: null,
    };
  }

  let verification = null;
  if (verifyBuild && verifyCommands.length > 0) {
    const stages = verifyCommands.map((cmd, idx) =>
      typeof cmd === 'string' ? { id: `verify-${idx + 1}`, cmd } : cmd
    );
    verification = runCompactGate({ stages, cwd: targetDir });
  }

  return {
    ok: verification ? verification.ok : true,
    mode: 'export',
    sourceDir,
    targetDir,
    exportedFiles: plannedWrites.length,
    replacedFiles: replacedTargets.size,
    scan,
    verification,
  };
}
