import { describe, expect, it } from 'vitest';
import stableFixture from './fixtures/stable-v160.8.json';
import beFixture from './fixtures/bleeding-28069.json';
import {
  BLEEDING_EDGE_ADAPTER,
  STABLE_ADAPTER,
  adapterFor,
  isTrustedDownloadUrl,
  parseGithubRelease,
} from '../src/core';
import { LauncherError } from '../src/core';

describe('release parsing', () => {
  it('parses a stable release and picks only the desktop Mindustry.jar', () => {
    const rel = parseGithubRelease(stableFixture, STABLE_ADAPTER);
    expect(rel.tag).toBe('v160.8');
    expect(STABLE_ADAPTER.parseTag(rel.tag).label).toBe('160.8');
    const jar = STABLE_ADAPTER.selectGameJar(rel);
    expect(jar.name).toBe('Mindustry.jar');
    expect(jar.sha256).toBe('6dd6da921d5021a84823456e05b477ee8de8511990d40de850b37dd0905152f2');
  });

  it('picks the BE desktop jar and ignores android/server builds', () => {
    const rel = parseGithubRelease(beFixture, BLEEDING_EDGE_ADAPTER);
    expect(BLEEDING_EDGE_ADAPTER.selectGameJar(rel).name).toBe('Mindustry-BE-Desktop-28069.jar');
    expect(BLEEDING_EDGE_ADAPTER.parseTag(rel.tag).label).toBe('build 28069');
  });

  it('fails clearly when the expected asset is missing', () => {
    const rel = parseGithubRelease({ ...stableFixture, assets: [] }, STABLE_ADAPTER);
    expect(() => STABLE_ADAPTER.selectGameJar(rel)).toThrow(LauncherError);
    try {
      STABLE_ADAPTER.selectGameJar(rel);
    } catch (e) {
      expect((e as LauncherError).code).toBe('asset-missing');
    }
  });

  it('refuses ambiguous asset sets', () => {
    const dup = {
      ...beFixture,
      assets: [...beFixture.assets, { ...beFixture.assets[1]!, name: 'Mindustry-BE-Desktop-28070.jar' }],
    };
    const rel = parseGithubRelease(dup, BLEEDING_EDGE_ADAPTER);
    expect(() => BLEEDING_EDGE_ADAPTER.selectGameJar(rel)).toThrow(/Several/);
  });

  it('drops assets whose download URL is not a trusted GitHub HTTPS address', () => {
    const payload = {
      ...stableFixture,
      assets: [
        { name: 'Mindustry.jar', size: 1, browser_download_url: 'http://github.com/x/Mindustry.jar' },
        { name: 'Mindustry.jar', size: 1, browser_download_url: 'https://evil.example/Mindustry.jar' },
        { name: 'Mindustry.jar', size: 1, browser_download_url: 'https://user:pw@github.com/Mindustry.jar' },
      ],
    };
    const rel = parseGithubRelease(payload, STABLE_ADAPTER);
    expect(rel.assets).toHaveLength(0);
  });

  it('rejects malformed or draft payloads', () => {
    expect(() => parseGithubRelease(null, STABLE_ADAPTER)).toThrow(LauncherError);
    expect(() => parseGithubRelease({ ...stableFixture, draft: true }, STABLE_ADAPTER)).toThrow(/Draft/);
    expect(() => STABLE_ADAPTER.parseTag('nightly')).toThrow(LauncherError);
    expect(() => BLEEDING_EDGE_ADAPTER.parseTag('v160.8')).toThrow(LauncherError);
  });

  it('ignores digests that are not sha256 hex', () => {
    const payload = {
      ...stableFixture,
      assets: [{ ...stableFixture.assets[2]!, digest: 'md5:abc' }],
    };
    expect(parseGithubRelease(payload, STABLE_ADAPTER).assets[0]!.sha256).toBeUndefined();
  });

  it('maps channels to adapters', () => {
    expect(adapterFor('stable').repo).toBe('Anuken/Mindustry');
    expect(adapterFor('bleeding-edge').repo).toBe('Anuken/MindustryBuilds');
  });

  it('URL allowlist', () => {
    expect(isTrustedDownloadUrl('https://objects.githubusercontent.com/a')).toBe(true);
    expect(isTrustedDownloadUrl('https://github.com:8443/a')).toBe(false);
    expect(isTrustedDownloadUrl('not a url')).toBe(false);
  });
});
