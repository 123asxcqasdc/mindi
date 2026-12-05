import { LauncherError } from './errors';

const MAX_ENTRY_NAME_LENGTH = 512;
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/**
 * Validates a ZIP/JAR entry name and returns it as a normalised POSIX relative
 * path. Rejects absolute paths, drive letters, backslashes, "..", NUL bytes and
 * Windows reserved device names (Zip Slip and related tricks).
 */
export function normalizeArchiveEntry(name: string): string {
  const fail = (why: string): never => {
    throw new LauncherError('unsafe-archive-entry', `Unsafe archive entry ${JSON.stringify(name)}: ${why}`);
  };
  if (name.length === 0 || name.length > MAX_ENTRY_NAME_LENGTH) fail('bad length');
  if (name.includes('\0')) fail('NUL byte');
  if (name.includes('\\')) fail('backslash separator');
  if (name.startsWith('/')) fail('absolute path');
  if (/^[A-Za-z]:/.test(name)) fail('drive letter');

  const trimmed = name.endsWith('/') ? name.slice(0, -1) : name;
  if (trimmed.length === 0) fail('empty path');
  const segments = trimmed.split('/');
  for (const seg of segments) {
    if (seg === '' || seg === '.' || seg === '..') fail('empty, "." or ".." segment');
    if (WINDOWS_RESERVED.test(seg)) fail('Windows reserved name');
    if (/[\x00-\x1f]/.test(seg)) fail('control character');
  }
  return segments.join('/');
}

const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;

/** ZIP stores Unix mode in the high 16 bits of the external attributes. */
export function rejectSymlinkMode(unixMode: number | undefined, entryName: string): void {
  if (unixMode !== undefined && (unixMode & S_IFMT) === S_IFLNK) {
    throw new LauncherError('unsafe-archive-entry', `Symbolic link entry is not allowed: ${JSON.stringify(entryName)}`);
  }
}

export interface ExtractionLimits {
  maxEntries: number;
  maxTotalBytes: number;
  maxEntryBytes: number;
}

export const DEFAULT_IMPORT_LIMITS: ExtractionLimits = {
  maxEntries: 5000,
  maxTotalBytes: 512 * 1024 * 1024,
  maxEntryBytes: 128 * 1024 * 1024,
};

/** Tracks declared sizes while extracting, so zip bombs are refused before writing. */
export class ExtractionBudget {
  private entries = 0;
  private total = 0;

  constructor(private readonly limits: ExtractionLimits = DEFAULT_IMPORT_LIMITS) {}

  /** Call before writing each entry with the uncompressed size declared in the archive. */
  addEntry(declaredSize: number): void {
    this.entries += 1;
    if (this.entries > this.limits.maxEntries) {
      throw new LauncherError('archive-limit-exceeded', 'Too many archive entries');
    }
    if (!Number.isSafeInteger(declaredSize) || declaredSize < 0) {
      throw new LauncherError('archive-limit-exceeded', 'Invalid declared entry size');
    }
    if (declaredSize > this.limits.maxEntryBytes) {
      throw new LauncherError('archive-limit-exceeded', 'Archive entry is too large');
    }
    this.total += declaredSize;
    if (this.total > this.limits.maxTotalBytes) {
      throw new LauncherError('archive-limit-exceeded', 'Archive expands beyond the size limit');
    }
  }

  get totals(): { entries: number; bytes: number } {
    return { entries: this.entries, bytes: this.total };
  }
}

const PROFILE_ID_RE = /^[a-z0-9][a-z0-9-]{7,63}$/;

export function isValidProfileId(id: string): boolean {
  return PROFILE_ID_RE.test(id);
}

/** Per-profile data directory, relative to the launcher data root. Never derived from user text. */
export function profileDataRelPath(profileId: string): string {
  if (!isValidProfileId(profileId)) {
    throw new LauncherError('invalid-profile', 'Invalid profile id');
  }
  return `profiles/${profileId}/data`;
}

/** Heuristic check for an absolute path on Linux or Windows. */
export function isAbsolutePath(p: string): boolean {
  return p.startsWith('/') || /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\');
}
