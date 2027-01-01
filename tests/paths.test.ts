import { describe, expect, it } from 'vitest';
import {
  ExtractionBudget,
  isValidProfileId,
  normalizeArchiveEntry,
  profileDataRelPath,
  rejectSymlinkMode,
  LauncherError,
} from '../src/core';

const codeOf = (fn: () => unknown) => {
  try {
    fn();
    return null;
  } catch (e) {
    return (e as LauncherError).code;
  }
};

describe('archive entry validation (Zip Slip)', () => {
  it.each([
    'mods/a.jar',
    'mods/',
    'Мод/карта.msav',
    'dir with spaces/file name.txt',
  ])('accepts %s', (name) => {
    expect(codeOf(() => normalizeArchiveEntry(name))).toBeNull();
  });

  it.each([
    ['../evil.txt', 'parent traversal'],
    ['mods/../../evil.txt', 'nested traversal'],
    ['/etc/passwd', 'absolute'],
    ['C:/Windows/x.dll', 'drive letter'],
    ['mods\\..\\evil', 'backslash'],
    ['a\0b', 'NUL'],
    ['CON.txt', 'reserved name'],
    ['mods//x', 'empty segment'],
    ['./x', 'dot segment'],
    ['', 'empty'],
    ['x'.repeat(600), 'too long'],
  ])('rejects %s (%s)', (name) => {
    expect(codeOf(() => normalizeArchiveEntry(name))).toBe('unsafe-archive-entry');
  });

  it('normalises a trailing slash on directories', () => {
    expect(normalizeArchiveEntry('mods/')).toBe('mods');
  });

  it('rejects symlink entries by unix mode', () => {
    expect(codeOf(() => rejectSymlinkMode(0o120777, 'link'))).toBe('unsafe-archive-entry');
    expect(codeOf(() => rejectSymlinkMode(0o100644, 'file'))).toBeNull();
    expect(codeOf(() => rejectSymlinkMode(undefined, 'unknown'))).toBeNull();
  });
});

describe('extraction budget', () => {
  it('refuses archives that declare too many bytes', () => {
    const budget = new ExtractionBudget({ maxEntries: 10, maxTotalBytes: 100, maxEntryBytes: 60 });
    budget.addEntry(50);
    expect(codeOf(() => budget.addEntry(60))).toBe('archive-limit-exceeded');
  });

  it('refuses too many entries and invalid sizes', () => {
    const budget = new ExtractionBudget({ maxEntries: 2, maxTotalBytes: 1000, maxEntryBytes: 1000 });
    budget.addEntry(1);
    budget.addEntry(1);
    expect(codeOf(() => budget.addEntry(1))).toBe('archive-limit-exceeded');
    expect(codeOf(() => new ExtractionBudget().addEntry(-1))).toBe('archive-limit-exceeded');
  });
});

describe('profile identifiers and data paths', () => {
  it('only accepts lowercase slug ids', () => {
    expect(isValidProfileId('abcd1234-ef56')).toBe(true);
    expect(isValidProfileId('../etc')).toBe(false);
    expect(isValidProfileId('ABCDEF12')).toBe(false);
    expect(isValidProfileId('short')).toBe(false);
  });

  it('derives the data dir from the id only', () => {
    expect(profileDataRelPath('abcd1234')).toBe('profiles/abcd1234/data');
    expect(codeOf(() => profileDataRelPath('../x'))).toBe('invalid-profile');
  });
});
