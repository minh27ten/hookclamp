import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.html',
  '.css',
  '.md',
  '.txt',
  '.svg',
  '.yml',
  '.yaml',
  '.toml',
]);

// Build absolute-path regexes dynamically so this source file never matches itself.
function buildAbsPathRegexes() {
  const winDrive = new RegExp('(?:^|[^A-Za-z0-9])([A-Za-z]:(?:' + '\\\\' + '[^\\\\\\s"\'<>|]+){2,})');
  const unixHome = new RegExp('\\/(?:' + 'Users' + '|' + 'home' + ')\\/[A-Za-z0-9._-]+\\/');
  return [
    { label: 'windows-abs-path', re: winDrive },
    { label: 'unix-home-path', re: unixHome },
  ];
}

export function scanDirectoryForLeaks(rootDir, policy = {}) {
  const absRoot = path.resolve(rootDir);
  if (!fs.existsSync(absRoot)) {
    throw new Error(`Scan directory does not exist: ${absRoot}`);
  }

  const excludeDirs = new Set(policy.excludeDirs ?? ['node_modules', '.git', '.hookclamp-logs']);
  const textExtensions = new Set(
    (policy.textExtensions ?? Array.from(DEFAULT_TEXT_EXTENSIONS)).map((e) => e.toLowerCase())
  );
  const forbiddenBasenames = new Set(
    (policy.forbiddenBasenames ?? []).map((b) => String(b).toLowerCase())
  );
  const forbiddenTokens = (policy.forbiddenTokens ?? []).map((t) => ({
    raw: String(t),
    lower: String(t).toLowerCase(),
  }));
  const forbiddenRegexes = (policy.forbiddenRegexes ?? []).map((p) => ({
    raw: String(p),
    re: new RegExp(p, 'i'),
  }));
  const disallowedScripts = new Set(policy.disallowedPackageScripts ?? []);
  const failOnAbsolutePaths = Boolean(policy.failOnAbsolutePaths);
  const absPathRegexes = failOnAbsolutePaths ? buildAbsPathRegexes() : [];

  const findings = [];
  let scannedFiles = 0;

  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (excludeDirs.has(entry.name)) continue;
      const fullPath = path.join(dir, entry.name);
      const relPath = path.relative(absRoot, fullPath).replace(/\\/g, '/');

      if (forbiddenBasenames.has(entry.name.toLowerCase())) {
        findings.push({
          type: 'forbidden-basename',
          file: relPath,
          line: 0,
          match: entry.name,
          message: `Forbidden file or directory name "${entry.name}".`,
        });
      }

      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }

      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!textExtensions.has(ext) && entry.name !== 'LICENSE' && !entry.name.startsWith('.git')) {
        continue;
      }

      scannedFiles += 1;
      const content = fs.readFileSync(fullPath, 'utf8');

      if (entry.name === 'package.json' && disallowedScripts.size > 0) {
        try {
          const pkg = JSON.parse(content);
          for (const scriptName of Object.keys(pkg.scripts ?? {})) {
            if (disallowedScripts.has(scriptName)) {
              findings.push({
                type: 'disallowed-script',
                file: relPath,
                line: 0,
                match: scriptName,
                message: `Disallowed package.json script "${scriptName}".`,
              });
            }
          }
        } catch (err) {
          findings.push({
            type: 'invalid-json',
            file: relPath,
            line: 0,
            match: 'package.json',
            message: `Invalid JSON in package.json: ${err.message}`,
          });
        }
      }

      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        const lineText = lines[i];
        const lowerLine = lineText.toLowerCase();

        for (const token of forbiddenTokens) {
          if (lowerLine.includes(token.lower)) {
            findings.push({
              type: 'forbidden-token',
              file: relPath,
              line: i + 1,
              match: token.raw,
              message: `Forbidden token "${token.raw}" found.`,
            });
          }
        }

        for (const rule of forbiddenRegexes) {
          if (rule.re.test(lineText)) {
            findings.push({
              type: 'forbidden-regex',
              file: relPath,
              line: i + 1,
              match: rule.raw,
              message: `Forbidden regex "${rule.raw}" matched.`,
            });
          }
        }

        for (const absRule of absPathRegexes) {
          const hit = absRule.re.exec(lineText);
          if (hit) {
            const matchedValue = hit[1] ?? hit[0];
            findings.push({
              type: 'absolute-path',
              file: relPath,
              line: i + 1,
              match: matchedValue,
              message: `Machine-specific path (${absRule.label}) leaked: "${matchedValue}".`,
            });
          }
        }
      }
    }
  }

  walk(absRoot);
  return {
    ok: findings.length === 0,
    scannedFiles,
    findings,
  };
}
