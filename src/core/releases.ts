import { LauncherError } from './errors';

/**
 * Release source adapters. Each adapter knows where a channel lives and how to
 * pick the desktop game JAR from a release. Nothing here hard-codes a single
 * tag: tags and asset names are matched by pattern and must be unambiguous.
 */
export type Channel = 'stable' | 'bleeding-edge';

export interface ReleaseAsset {
  name: string;
  size: number;
  downloadUrl: string;
  /** SHA-256 from the GitHub API `digest` field, if present. See docs/update-matrix.md for trust notes. */
  sha256?: string;
}

export interface ReleaseInfo {
  channel: Channel;
  repo: string;
  tag: string;
  publishedAt: string;
  prerelease: boolean;
  assets: ReleaseAsset[];
}

export interface ReleaseSourceAdapter {
  channel: Channel;
  repo: string;
  /** Returns the tag label shown to the user, or throws if the tag is not recognised. */
  parseTag(tag: string): { label: string };
  /** Chooses the single game JAR for this channel. */
  selectGameJar(release: ReleaseInfo): ReleaseAsset;
}

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

/** Only HTTPS URLs on GitHub download hosts, without credentials or custom ports. */
export function isTrustedDownloadUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return (
    url.protocol === 'https:' &&
    url.username === '' &&
    url.password === '' &&
    url.port === '' &&
    ALLOWED_DOWNLOAD_HOSTS.has(url.hostname)
  );
}

function parseDigest(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const m = /^sha256:([0-9a-f]{64})$/i.exec(raw);
  return m ? m[1]!.toLowerCase() : undefined;
}

/** Parses the subset of a GitHub release JSON object that the launcher uses. Input is untrusted. */
export function parseGithubRelease(
  raw: unknown,
  adapter: ReleaseSourceAdapter,
): ReleaseInfo {
  if (typeof raw !== 'object' || raw === null) {
    throw new LauncherError('invalid-release', 'Release payload is not an object');
  }
  const r = raw as Record<string, unknown>;
  if (typeof r.tag_name !== 'string' || typeof r.published_at !== 'string') {
    throw new LauncherError('invalid-release', 'Release is missing tag_name or published_at');
  }
  if (r.draft === true) {
    throw new LauncherError('invalid-release', 'Draft releases are not used');
  }
  const assetsRaw = Array.isArray(r.assets) ? r.assets : [];
  const assets: ReleaseAsset[] = [];
  for (const item of assetsRaw) {
    if (typeof item !== 'object' || item === null) continue;
    const a = item as Record<string, unknown>;
    if (typeof a.name !== 'string' || typeof a.browser_download_url !== 'string') continue;
    if (!isTrustedDownloadUrl(a.browser_download_url)) continue; // silently drop untrusted hosts
    assets.push({
      name: a.name,
      size: typeof a.size === 'number' && Number.isFinite(a.size) ? a.size : 0,
      downloadUrl: a.browser_download_url,
      sha256: parseDigest(a.digest),
    });
  }
  return {
    channel: adapter.channel,
    repo: adapter.repo,
    tag: r.tag_name,
    publishedAt: r.published_at,
    prerelease: r.prerelease === true,
    assets,
  };
}

const STABLE_TAG_RE = /^v(\d+(?:\.\d+)+)$/;
const BE_BUILD_RE = /^\d+$/;
const STABLE_JAR = 'Mindustry.jar';
const BE_JAR_RE = /^Mindustry-BE-Desktop-(\d+)\.jar$/;

export const STABLE_ADAPTER: ReleaseSourceAdapter = {
  channel: 'stable',
  repo: 'Anuken/Mindustry',
  parseTag(tag) {
    const m = STABLE_TAG_RE.exec(tag);
    if (!m) throw new LauncherError('invalid-release', `Unrecognised stable tag: ${tag}`);
    return { label: m[1]! };
  },
  selectGameJar(release) {
    return pickSingle(release, (name) => name === STABLE_JAR, 'desktop Mindustry.jar');
  },
};

export const BLEEDING_EDGE_ADAPTER: ReleaseSourceAdapter = {
  channel: 'bleeding-edge',
  repo: 'Anuken/MindustryBuilds',
  parseTag(tag) {
    if (!BE_BUILD_RE.test(tag)) throw new LauncherError('invalid-release', `Unrecognised build tag: ${tag}`);
    return { label: `build ${tag}` };
  },
  selectGameJar(release) {
    return pickSingle(release, (name) => BE_JAR_RE.test(name), 'Mindustry-BE-Desktop-<build>.jar');
  },
};

function pickSingle(
  release: ReleaseInfo,
  predicate: (name: string) => boolean,
  description: string,
): ReleaseAsset {
  const matches = release.assets.filter((a) => predicate(a.name));
  if (matches.length === 0) {
    throw new LauncherError('asset-missing', `No ${description} asset in ${release.repo} ${release.tag}`);
  }
  if (matches.length > 1) {
    throw new LauncherError('asset-ambiguous', `Several ${description} assets in ${release.repo} ${release.tag}`);
  }
  return matches[0]!;
}

export function adapterFor(channel: Channel): ReleaseSourceAdapter {
  return channel === 'stable' ? STABLE_ADAPTER : BLEEDING_EDGE_ADAPTER;
}
