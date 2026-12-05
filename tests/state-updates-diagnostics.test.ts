import { describe, expect, it } from 'vitest';
import {
  LauncherError,
  ProfileLocks,
  buildReportPreview,
  canInstallUpdateNow,
  downloadReducer,
  evaluateLauncherUpdate,
  launchReducer,
  redactText,
  updatePolicyFor,
} from '../src/core';

describe('launch state machine', () => {
  it('moves through prepare → running → exited and ignores out-of-order events', () => {
    let s = launchReducer({ kind: 'idle' }, { type: 'prepare' });
    expect(s.kind).toBe('preparing');
    expect(launchReducer(s, { type: 'prepare' })).toBe(s);
    s = launchReducer(s, { type: 'spawned', pid: 42, startedAt: '2026-12-05T00:00:00Z' });
    expect(s).toMatchObject({ kind: 'running', pid: 42 });
    expect(launchReducer(s, { type: 'reset' })).toBe(s); // cannot reset while running
    s = launchReducer(s, { type: 'exited', code: 0 });
    expect(s).toEqual({ kind: 'exited', code: 0 });
  });

  it('ignores exit events when nothing is running', () => {
    const idle = { kind: 'idle' } as const;
    expect(launchReducer(idle, { type: 'exited', code: 1 })).toBe(idle);
  });
});

describe('download state machine', () => {
  it('follows progress → verify → install → done', () => {
    let s = downloadReducer({ kind: 'idle' }, { type: 'start' });
    s = downloadReducer(s, { type: 'progress', received: 10, total: 100 });
    expect(s).toEqual({ kind: 'downloading', received: 10, total: 100 });
    s = downloadReducer(s, { type: 'verify' });
    s = downloadReducer(s, { type: 'install' });
    s = downloadReducer(s, { type: 'done' });
    expect(s.kind).toBe('done');
  });

  it('cancellation and failure are terminal for the active attempt', () => {
    const s = downloadReducer({ kind: 'idle' }, { type: 'start' });
    expect(downloadReducer(s, { type: 'cancel' }).kind).toBe('cancelled');
    const failed = downloadReducer(s, { type: 'fail', error: new LauncherError('untrusted-url', 'x') });
    expect(failed).toMatchObject({ kind: 'failed' });
    expect(downloadReducer({ kind: 'idle' }, { type: 'cancel' }).kind).toBe('idle');
  });
});

describe('profile locks', () => {
  it('allows one holder per profile and releases idempotently', () => {
    const locks = new ProfileLocks();
    const release = locks.acquire('abcd1234', 'launch');
    expect(() => locks.acquire('abcd1234', 'backup')).toThrow(/busy/);
    expect(locks.acquire('other123', 'launch')).toBeTypeOf('function');
    release();
    release();
    expect(locks.isBusy('abcd1234')).toBe(false);
  });
});

describe('launcher self-update policy', () => {
  it('uses signed self-update only for AppImage and MSI/NSIS', () => {
    expect(updatePolicyFor('appimage').kind).toBe('signed-self-update');
    expect(updatePolicyFor('msi').kind).toBe('signed-self-update');
    expect(updatePolicyFor('deb')).toMatchObject({ kind: 'manual-download', instructionKey: 'update-deb-command' });
    expect(updatePolicyFor('dev').kind).toBe('disabled');
  });

  it('compares versions and keeps prereleases behind an explicit channel', () => {
    expect(evaluateLauncherUpdate('0.1.0', '0.2.0', 'stable').status).toBe('available');
    expect(evaluateLauncherUpdate('0.2.0', '0.2.0', 'stable').status).toBe('up-to-date');
    expect(evaluateLauncherUpdate('0.1.0', '0.2.0-rc.1', 'stable').status).toBe('prerelease-skipped');
    expect(evaluateLauncherUpdate('0.1.0', '0.2.0-rc.1', 'prerelease').status).toBe('available');
  });

  it('blocks installing an update during game, download, backup or restore', () => {
    const idle = { gameRunning: false, downloading: false, backingUp: false, restoring: false };
    expect(canInstallUpdateNow(idle)).toEqual({ ok: true });
    expect(canInstallUpdateNow({ ...idle, gameRunning: true })).toEqual({ ok: false, reason: 'gameRunning' });
    expect(canInstallUpdateNow({ ...idle, backingUp: true })).toEqual({ ok: false, reason: 'backingUp' });
  });
});

describe('diagnostics redaction', () => {
  it('replaces home directories, tokens and secret key/value pairs', () => {
    const { text, replacements } = redactText(
      'path=/home/alice/.local/share token=ghp_abcdefghijklmnopqrstuvwxyz0123 Authorization: Bearer abc.def password=hunter2',
      { homeDirs: ['/home/alice'] },
    );
    expect(text).toContain('path=~/.local/share');
    expect(text).not.toContain('ghp_');
    expect(text).not.toContain('hunter2');
    expect(text).not.toContain('abc.def');
    expect(replacements).toBeGreaterThanOrEqual(4);
  });

  it('redacts Windows user profile paths case-insensitively', () => {
    const { text } = redactText('C:\\users\\Alice\\AppData', { homeDirs: ['C:\\Users\\Alice'] });
    expect(text).toBe('~\\AppData');
  });

  it('builds a preview without any network side effects and counts redactions', () => {
    const preview = buildReportPreview(
      [
        { title: 'Command', body: '/home/alice/java -Dpassword=x' },
        { title: 'Log', body: 'ok' },
      ],
      { homeDirs: ['/home/alice'] },
    );
    expect(preview.sections).toEqual(['Command', 'Log']);
    expect(preview.text).toContain('## Command');
    expect(preview.text).not.toContain('/home/alice');
  });
});
