import { describe, expect, it } from 'vitest';
import {
  cloneProfile,
  createProfile,
  deleteProfile,
  memoryAdvice,
  renameProfile,
  validateJvmArgs,
  validateMemoryMb,
  type Profile,
  LauncherError,
  DEFAULT_MEMORY_MB,
} from '../src/core';

let counter = 0;
const newId = () => `prof${String(++counter).padStart(4, '0')}-x`;
const make = (name: string, existing: Profile[] = []) => createProfile(existing, { name }, newId);

describe('profiles', () => {
  it('creates profiles with conservative defaults and unique names', () => {
    const a = make('Main');
    expect(a.memoryMb).toBe(DEFAULT_MEMORY_MB);
    expect(a.backup.enabled).toBe(true);
    expect(() => make('  main ', [a])).toThrow(/already exists/);
  });

  it('trims and collapses whitespace in names; rejects control characters', () => {
    expect(make('  Test   Profile ').name).toBe('Test Profile');
    expect(() => make('bad\u0007name')).toThrow(LauncherError);
    expect(() => make('   ')).toThrow(LauncherError);
  });

  it('renames without clashing with itself', () => {
    const a = make('A');
    const b = make('B', [a]);
    const renamed = renameProfile([a, b], a.id, 'a');
    expect(renamed[0]!.name).toBe('a');
    expect(() => renameProfile([a, b], a.id, 'B')).toThrow(/already exists/);
  });

  it('clones settings but gives the clone a new id and independent JVM args', () => {
    const a = { ...make('Src'), extraJvmArgs: ['-XX:+UseG1GC'] };
    const clone = cloneProfile([a], a.id, 'Copy', newId);
    expect(clone.id).not.toBe(a.id);
    expect(clone.memoryMb).toBe(a.memoryMb);
    clone.extraJvmArgs.push('-Dx=1');
    expect(a.extraJvmArgs).toEqual(['-XX:+UseG1GC']);
  });

  it('requires confirmation and never deletes the last profile', () => {
    const a = make('A');
    const b = make('B', [a]);
    expect(() => deleteProfile([a, b], a.id, { confirmed: false })).toThrow(/confirmed/);
    expect(deleteProfile([a, b], a.id, { confirmed: true }).map((p) => p.id)).toEqual([b.id]);
    expect(() => deleteProfile([a], a.id, { confirmed: true })).toThrow(/last profile/);
  });
});

describe('JVM arguments and memory', () => {
  it('accepts ordinary flags and keeps them verbatim', () => {
    expect(validateJvmArgs(['-XX:+UseG1GC', '-Dfile.encoding=UTF-8'])).toEqual(['-XX:+UseG1GC', '-Dfile.encoding=UTF-8']);
  });

  it('rejects arguments that would bypass launcher-managed settings', () => {
    for (const bad of ['-Xmx4g', '-Xms512m', '-Dmindustry.data.dir=/tmp/x', 'notaflag', '-X\nmalicious']) {
      expect(() => validateJvmArgs([bad])).toThrow(LauncherError);
    }
  });

  it('validates memory bounds', () => {
    expect(() => validateMemoryMb(100)).toThrow(LauncherError);
    expect(() => validateMemoryMb(1024.5)).toThrow(LauncherError);
    expect(validateMemoryMb(2048)).toBe(2048);
  });

  it('warns instead of silently allocating a large heap', () => {
    expect(memoryAdvice(1536, 8192).level).toBe('ok');
    expect(memoryAdvice(6000, 8192).messages).toContain('over-half-of-ram');
    expect(memoryAdvice(6000, 8192).messages).toContain('high-for-typical-pc');
    expect(memoryAdvice(1024, null).messages).toEqual(['ram-unknown']);
  });
});
