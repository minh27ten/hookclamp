import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectPayloadSchema,
  evaluatePreToolUse,
  evaluateSessionStart,
  formatHookOutput,
  matchPathRule,
} from '../src/boundary-hook.mjs';

const policy = {
  sessionMessage: 'guardrails ready',
  readDeny: ['.env', '.env.*', '**/secrets/**', 'dist/*.html', 're:private-.*\\.key$'],
  writeDeny: ['dist/**', 'releases/**'],
  blockForcePush: true,
  allowForceWithLease: false,
  blockForceTag: true,
  blockShellReadBypass: true,
  shellDenyPatterns: ['\\bdrop\\s+database\\b'],
};

describe('boundary-hook', () => {
  it('matches path rules across basename, glob, and regex', () => {
    assert.equal(matchPathRule('app/.env', '.env'), true);
    assert.equal(matchPathRule('app/.env.local', '.env.*'), true);
    assert.equal(matchPathRule('repo/secrets/token.json', '**/secrets/**'), true);
    assert.equal(matchPathRule('dist/bundle.html', 'dist/*.html'), true);
    assert.equal(matchPathRule('keys/private-prod.key', 're:private-.*\\.key$'), true);
    assert.equal(matchPathRule('src/index.mjs', '.env'), false);
  });

  it('detects Antigravity vs Claude Code payload schemas', () => {
    assert.equal(
      detectPayloadSchema({ hookEventName: 'PreToolUse', toolCall: { name: 'read_file', args: {} } }),
      'antigravity'
    );
    assert.equal(
      detectPayloadSchema({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: {} }),
      'claude-code'
    );
  });

  it('denies protected reads and allows safe reads (Antigravity)', () => {
    const deny = evaluatePreToolUse(
      { hookEventName: 'PreToolUse', toolCall: { name: 'read_file', args: { Path: '/repo/.env' } } },
      policy
    );
    assert.equal(deny.decision, 'deny');
    assert.match(deny.reason, /Read boundary violation/);

    const allow = evaluatePreToolUse(
      { hookEventName: 'PreToolUse', toolCall: { name: 'read_file', args: { Path: '/repo/src/app.mjs' } } },
      policy
    );
    assert.equal(allow.decision, 'allow');

    const formatted = formatHookOutput('antigravity', 'PreToolUse', deny);
    assert.equal(formatted.decision, 'deny');
    assert.ok(formatted.reason);
  });

  it('denies protected writes and allows safe writes (Claude Code)', () => {
    const deny = evaluatePreToolUse(
      {
        hook_event_name: 'PreToolUse',
        tool_name: 'Edit',
        tool_input: { file_path: 'dist/app.js' },
      },
      policy
    );
    assert.equal(deny.decision, 'deny');
    const formatted = formatHookOutput('claude-code', 'PreToolUse', deny);
    assert.equal(formatted.hookSpecificOutput.permissionDecision, 'deny');
    assert.match(formatted.hookSpecificOutput.permissionDecisionReason, /Write boundary violation/);

    const allow = evaluatePreToolUse(
      {
        hook_event_name: 'PreToolUse',
        tool_name: 'Write',
        tool_input: { file_path: 'src/util.mjs' },
      },
      policy
    );
    assert.equal(allow.decision, 'allow');
  });

  it('blocks force-push, force-tag, custom shell deny patterns, and shell read bypasses', () => {
    const forcePush = evaluatePreToolUse(
      { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push --force origin main' } },
      policy
    );
    assert.equal(forcePush.decision, 'deny');

    const shortForcePush = evaluatePreToolUse(
      { hookEventName: 'PreToolUse', toolCall: { name: 'run_command', args: { CommandLine: 'git push -f origin main' } } },
      policy
    );
    assert.equal(shortForcePush.decision, 'deny');

    const forceTag = evaluatePreToolUse(
      { hookEventName: 'PreToolUse', toolCall: { name: 'run_command', args: { CommandLine: 'git tag -f v1.0.0' } } },
      policy
    );
    assert.equal(forceTag.decision, 'deny');

    const shellBypass = evaluatePreToolUse(
      { hookEventName: 'PreToolUse', toolCall: { name: 'run_command', args: { CommandLine: 'cat .env' } } },
      policy
    );
    assert.equal(shellBypass.decision, 'deny');
    assert.match(shellBypass.reason, /Read bypass violation/);

    const psBypass = evaluatePreToolUse(
      { hookEventName: 'PreToolUse', toolCall: { name: 'run_command', args: { CommandLine: 'Get-Content repo/secrets/api.txt' } } },
      policy
    );
    assert.equal(psBypass.decision, 'deny');

    const customDeny = evaluatePreToolUse(
      { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'psql -c "DROP DATABASE prod"' } },
      policy
    );
    assert.equal(customDeny.decision, 'deny');

    const safeShell = evaluatePreToolUse(
      { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git status && npm test' } },
      policy
    );
    assert.equal(safeShell.decision, 'allow');
  });

  it('respects allowForceWithLease when enabled', () => {
    const relaxed = { ...policy, allowForceWithLease: true };
    const lease = evaluatePreToolUse(
      { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push --force-with-lease origin feat' } },
      relaxed
    );
    assert.equal(lease.decision, 'allow');

    const hardForce = evaluatePreToolUse(
      { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'git push --force origin feat' } },
      relaxed
    );
    assert.equal(hardForce.decision, 'deny');
  });

  it('formats SessionStart output for both runtimes', () => {
    const res = evaluateSessionStart(policy);
    const ag = formatHookOutput('antigravity', 'SessionStart', res);
    assert.equal(ag.injectSteps[0].systemMessage.systemMessage, 'guardrails ready');
    const cc = formatHookOutput('claude-code', 'SessionStart', res);
    assert.equal(cc.hookSpecificOutput.additionalContext, 'guardrails ready');
  });
});
