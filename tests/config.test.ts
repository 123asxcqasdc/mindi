import { describe, expect, it } from 'vitest';
import { CURRENT_CONFIG_VERSION, emptyConfig, migrateConfig, LauncherError, type Migration } from '../src/core';

describe('config migration', () => {
  it('loads a current config without reporting a migration', () => {
    const { config, migratedFrom } = migrateConfig(emptyConfig());
    expect(config.schemaVersion).toBe(CURRENT_CONFIG_VERSION);
    expect(migratedFrom).toBeNull();
  });

  it('runs registered migrations in order and reports the source version', () => {
    const v1: Migration = (raw) => ({ ...raw, settings: { ...(raw.settings as object), theme: 'dark' } });
    const raw = { schemaVersion: 1, settings: {}, profiles: [], activeProfileId: null };
    const { config, migratedFrom } = migrateConfig({ ...raw, schemaVersion: 1 }, { 1: v1 }, 2);
    expect(config.settings.theme).toBe('dark');
    expect(migratedFrom).toBe(1);
  });

  it('refuses configs from a newer launcher', () => {
    expect(() => migrateConfig({ schemaVersion: 99 })).toThrow(/newer/);
  });

  it('refuses a missing migration step', () => {
    expect(() => migrateConfig({ schemaVersion: 1 }, {}, 2)).toThrow(/No migration/);
  });

  it('rejects non-object roots and invalid versions', () => {
    expect(() => migrateConfig([])).toThrow(LauncherError);
    expect(() => migrateConfig({ schemaVersion: 'one' })).toThrow(/schemaVersion/);
  });

  it('rejects a profile with an invalid JVM argument instead of silently dropping it', () => {
    expect(() =>
      migrateConfig({
        schemaVersion: 1,
        settings: {},
        profiles: [{ id: 'abcd1234', name: 'One', memoryMb: 2048, extraJvmArgs: ['bogus'] }],
        activeProfileId: null,
      }),
    ).toThrow(/must start with/);
  });

  it('clears an activeProfileId that points to no profile', () => {
    const { config } = migrateConfig({
      schemaVersion: 1,
      settings: {},
      profiles: [{ id: 'abcd1234', name: 'One', memoryMb: 2048, extraJvmArgs: [] }],
      activeProfileId: 'missing',
    });
    expect(config.activeProfileId).toBeNull();
    expect(config.profiles[0]!.backup.keep).toBe(5);
  });

  it('rejects duplicate profile ids', () => {
    const p = { id: 'abcd1234', name: 'One', memoryMb: 2048, extraJvmArgs: [] };
    expect(() => migrateConfig({ schemaVersion: 1, profiles: [p, { ...p, name: 'Two' }] })).toThrow(/Duplicate/);
  });

  it('keeps settings within known values', () => {
    const { config } = migrateConfig({
      schemaVersion: 1,
      settings: { theme: 'neon', language: 'fr', updates: { channel: 'nightly', autoCheck: false } },
      profiles: [],
      activeProfileId: null,
    });
    expect(config.settings.theme).toBe('system');
    expect(config.settings.language).toBe('system');
    expect(config.settings.updates).toEqual({ autoCheck: false, channel: 'stable' });
  });
});
