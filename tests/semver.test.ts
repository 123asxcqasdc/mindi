import { describe, expect, it } from 'vitest';
import { compareSemVer, parseSemVer, LauncherError } from '../src/core';

const cmp = (a: string, b: string) => compareSemVer(parseSemVer(a), parseSemVer(b));

describe('semver', () => {
  it('orders core versions', () => {
    expect(cmp('1.2.3', '1.2.4')).toBe(-1);
    expect(cmp('v2.0.0', '1.9.9')).toBe(1);
    expect(cmp('1.0.0', 'v1.0.0')).toBe(0);
    expect(cmp('1.10.0', '1.9.0')).toBe(1);
  });

  it('applies SemVer prerelease precedence', () => {
    const chain = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0'];
    for (let i = 0; i < chain.length - 1; i++) {
      expect(cmp(chain[i]!, chain[i + 1]!)).toBe(-1);
    }
  });

  it('ignores build metadata', () => {
    expect(cmp('1.0.0+build.5', '1.0.0+build.9')).toBe(0);
  });

  it('rejects non-SemVer input, including Mindustry two-part tags', () => {
    for (const bad of ['1.2', '1.2.3.4', '01.2.3', 'latest', '', '1.0.0-']) {
      expect(() => parseSemVer(bad)).toThrow(LauncherError);
    }
  });
});
