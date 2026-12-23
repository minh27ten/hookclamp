import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_HOOK_CONFIG = {
  sessionMessage: '',
  readDeny: [],
  writeDeny: [],
  blockForcePush: true,
  allowForceWithLease: false,
  blockForceTag: true,
  blockShellReadBypass: true,
  shellDenyPatterns: [],
};

const READ_TOOLS = new Set([
  'read_file',
  'view_file',
  'view_file_outline',
  'view_code_item',
  'grep_search',
  'find_by_name',
  'read',
  'grep',
  'glob',
  'ls',
]);

const WRITE_TOOLS = new Set([
  'write_file',
  'edit_file',
  'write_to_file',
  'replace_file_content',
  'multi_replace_file_content',
  'write',
  'edit',
  'multiedit',
  'notebookedit',
]);

const SHELL_TOOLS = new Set(['run_command', 'bash', 'shell', 'execute_command']);

const SHELL_READER_RE = /\b(?:cat|type|more|less|head|tail|get-content|gc)\b/i;

export function normalizePath(input) {
  return String(input ?? '')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\.\//, '');
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function globToRegExp(pattern) {
  const norm = normalizePath(pattern).toLowerCase();
  let regex = '';
  for (let i = 0; i < norm.length; i += 1) {
    const ch = norm[i];
    if (ch === '*') {
      if (norm[i + 1] === '*') {
        if (norm[i + 2] === '/') {
          regex += '(?:.*/)?';
          i += 2;
        } else {
          regex += '.*';
          i += 1;
        }
      } else {
        regex += '[^/]*';
      }
    } else if (ch === '?') {
      regex += '[^/]';
    } else {
      regex += escapeRegExp(ch);
    }
  }
  return new RegExp(`(?:^|/)${regex}(?:$|/)`, 'i');
}

export function matchPathRule(targetPath, rule) {
  const normTarget = normalizePath(targetPath);
  if (!normTarget || !rule) return false;
  const rawRule = String(rule).trim();
  if (!rawRule) return false;

  if (rawRule.startsWith('re:')) {
    const expr = rawRule.slice(3);
    return new RegExp(expr, 'i').test(normTarget);
  }

  const normRule = normalizePath(rawRule).toLowerCase();
  const lowerTarget = normTarget.toLowerCase();

  if (normRule.includes('*') || normRule.includes('?')) {
    return globToRegExp(normRule).test(lowerTarget);
  }

  const baseName = path.posix.basename(lowerTarget);
  if (baseName === normRule) return true;
  if (lowerTarget === normRule) return true;
  if (normRule.endsWith('/')) {
    const trimmed = normRule.slice(0, -1);
    return lowerTarget.includes(`/${trimmed}/`) || lowerTarget.startsWith(`${trimmed}/`) || lowerTarget === trimmed;
  }
  return (
    lowerTarget.includes(`/${normRule}/`) ||
    lowerTarget.endsWith(`/${normRule}`) ||
    lowerTarget.startsWith(`${normRule}/`)
  );
}

function findMatchingRule(targetPath, rules) {
  for (const rule of rules ?? []) {
    if (matchPathRule(targetPath, rule)) {
      return rule;
    }
  }
  return null;
}

function shellStatementHitsRule(statement, rule) {
  const rawRule = String(rule).trim();
  if (!rawRule) return false;
  if (rawRule.startsWith('re:')) {
    return new RegExp(rawRule.slice(3), 'i').test(statement);
  }
  const normalizedStmt = normalizePath(statement);
  const tokens = normalizedStmt
    .split(/[\s'"`=,()]+/)
    .map((t) => t.replace(/^[;|&]+|[;|&]+$/g, ''))
    .filter(Boolean);
  for (const token of tokens) {
    if (matchPathRule(token, rawRule)) return true;
  }
  if (!rawRule.includes('*') && !rawRule.includes('?')) {
    const lowerRule = normalizePath(rawRule).toLowerCase();
    const lowerStmt = normalizedStmt.toLowerCase();
    if (lowerRule.length >= 3 && lowerStmt.includes(lowerRule)) {
      return true;
    }
  }
  return false;
}

export function loadGuardrailsConfig(configPath) {
  if (!configPath) return { ...DEFAULT_HOOK_CONFIG };
  const resolved = path.resolve(configPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Config file not found: ${resolved}`);
  }
  const parsed = JSON.parse(fs.readFileSync(resolved, 'utf8'));
  const hooks = parsed.hooks ?? parsed;
  return {
    sessionMessage: typeof hooks.sessionMessage === 'string' ? hooks.sessionMessage : '',
    readDeny: Array.isArray(hooks.readDeny) ? hooks.readDeny : [],
    writeDeny: Array.isArray(hooks.writeDeny) ? hooks.writeDeny : [],
    blockForcePush: hooks.blockForcePush !== false,
    allowForceWithLease: Boolean(hooks.allowForceWithLease),
    blockForceTag: hooks.blockForceTag !== false,
    blockShellReadBypass: hooks.blockShellReadBypass !== false,
    shellDenyPatterns: Array.isArray(hooks.shellDenyPatterns) ? hooks.shellDenyPatterns : [],
  };
}

export function detectPayloadSchema(payload) {
  if (!payload || typeof payload !== 'object') return 'antigravity';
  if (
    'hook_event_name' in payload ||
    'tool_name' in payload ||
    'tool_input' in payload
  ) {
    return 'claude-code';
  }
  return 'antigravity';
}

function extractToolInfo(payload, schema) {
  if (schema === 'claude-code') {
    return {
      eventName: String(payload?.hook_event_name ?? ''),
      toolName: String(payload?.tool_name ?? '').toLowerCase(),
      args: payload?.tool_input && typeof payload.tool_input === 'object' ? payload.tool_input : {},
    };
  }
  return {
    eventName: String(payload?.hookEventName ?? ''),
    toolName: String(payload?.toolCall?.name ?? '').toLowerCase(),
    args:
      payload?.toolCall?.args && typeof payload.toolCall.args === 'object'
        ? payload.toolCall.args
        : {},
  };
}

function extractTargetPath(args) {
  return String(
    args.Path ??
      args.path ??
      args.file_path ??
      args.AbsolutePath ??
      args.TargetFile ??
      args.SearchPath ??
      args.SearchDirectory ??
      args.target_file ??
      args.directory ??
      ''
  );
}

function extractShellCommand(args) {
  return String(args.CommandLine ?? args.command ?? args.cmd ?? '');
}

function isForcePush(cmd, allowForceWithLease) {
  const withoutLease = allowForceWithLease
    ? cmd.replace(/--force-with-lease(?:=\S+)?/gi, '')
    : cmd;
  return /\bgit\b[\s\S]*\bpush\b[\s\S]*(?:--force(?:-with-lease|-if-includes)?\b|(?:^|\s)-[a-zA-Z]*f[a-zA-Z]*(?=\s|$))/i.test(
    withoutLease
  );
}

function isForceTag(cmd) {
  return /\bgit\b[\s\S]*\btag\b[\s\S]*(?:--force\b|(?:^|\s)-[a-zA-Z]*f[a-zA-Z]*(?=\s|$))/i.test(cmd);
}

export function evaluatePreToolUse(payload, config = DEFAULT_HOOK_CONFIG) {
  const schema = detectPayloadSchema(payload);
  const { toolName, args } = extractToolInfo(payload, schema);

  if (READ_TOOLS.has(toolName)) {
    const target = extractTargetPath(args);
    const matched = findMatchingRule(target, config.readDeny);
    if (matched) {
      return {
        decision: 'deny',
        reason: `[hookclamp] Read boundary violation: "${normalizePath(target)}" matched rule "${matched}".`,
      };
    }
    return { decision: 'allow', reason: '' };
  }

  if (WRITE_TOOLS.has(toolName)) {
    const target = extractTargetPath(args);
    const matched = findMatchingRule(target, config.writeDeny);
    if (matched) {
      return {
        decision: 'deny',
        reason: `[hookclamp] Write boundary violation: "${normalizePath(target)}" matched rule "${matched}".`,
      };
    }
    return { decision: 'allow', reason: '' };
  }

  if (SHELL_TOOLS.has(toolName)) {
    const cmd = extractShellCommand(args);
    const statements = cmd.split(/(?:;|&&|\|\||\||\r?\n)+/).map((s) => s.trim()).filter(Boolean);

    for (const stmt of statements) {
      if (config.blockForcePush && isForcePush(stmt, config.allowForceWithLease)) {
        return {
          decision: 'deny',
          reason: '[hookclamp] Git safety violation: force-push is blocked by policy.',
        };
      }
      if (config.blockForceTag && isForceTag(stmt)) {
        return {
          decision: 'deny',
          reason: '[hookclamp] Git safety violation: overwriting tags with -f/--force is blocked by policy.',
        };
      }
      for (const pat of config.shellDenyPatterns ?? []) {
        if (new RegExp(pat, 'i').test(stmt)) {
          return {
            decision: 'deny',
            reason: `[hookclamp] Shell policy violation: command matched deny pattern "${pat}".`,
          };
        }
      }
      if (config.blockShellReadBypass && SHELL_READER_RE.test(stmt)) {
        for (const rule of config.readDeny ?? []) {
          if (shellStatementHitsRule(stmt, rule)) {
            return {
              decision: 'deny',
              reason: `[hookclamp] Read bypass violation: shell reader targeted protected pattern "${rule}".`,
            };
          }
        }
      }
    }

    return { decision: 'allow', reason: '' };
  }

  return { decision: 'allow', reason: '' };
}

export function evaluateSessionStart(config = DEFAULT_HOOK_CONFIG) {
  return {
    message: config.sessionMessage || '',
  };
}

export function formatHookOutput(schema, eventName, result) {
  const lowerEvent = String(eventName ?? '').toLowerCase();
  if (lowerEvent === 'sessionstart') {
    const msg = result?.message ?? '';
    if (!msg) return {};
    if (schema === 'claude-code') {
      return {
        hookSpecificOutput: {
          hookEventName: 'SessionStart',
          additionalContext: msg,
        },
      };
    }
    return {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: msg,
          },
        },
      ],
    };
  }

  if (lowerEvent === 'pretooluse') {
    if (schema === 'claude-code') {
      const out = {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: result?.decision === 'deny' ? 'deny' : 'allow',
        },
      };
      if (result?.reason) {
        out.hookSpecificOutput.permissionDecisionReason = result.reason;
      }
      return out;
    }
    const out = { decision: result?.decision === 'deny' ? 'deny' : 'allow' };
    if (result?.reason) {
      out.reason = result.reason;
    }
    return out;
  }

  return {};
}

export function runHookFromStdin(configPath) {
  let raw = '';
  try {
    raw = fs.readFileSync(0, 'utf8');
  } catch {
    process.stdout.write('{}\n');
    return;
  }
  if (!raw || !raw.trim()) {
    process.stdout.write('{}\n');
    return;
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    process.stdout.write('{}\n');
    return;
  }

  const config = loadGuardrailsConfig(configPath);
  const schema = detectPayloadSchema(payload);
  const { eventName } = extractToolInfo(payload, schema);
  const lowerEvent = eventName.toLowerCase();

  let output = {};
  if (lowerEvent === 'sessionstart') {
    output = formatHookOutput(schema, eventName, evaluateSessionStart(config));
  } else if (lowerEvent === 'pretooluse') {
    output = formatHookOutput(schema, eventName, evaluatePreToolUse(payload, config));
  }

  process.stdout.write(`${JSON.stringify(output)}\n`);
}
