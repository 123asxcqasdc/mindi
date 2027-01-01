import { LauncherError } from './errors';
import { isAbsolutePath } from './paths';
import type { Profile } from './profiles';

export interface LaunchPlan {
  /** Executable path; never resolved through a shell. */
  program: string;
  /** Arguments as an array; each entry is passed verbatim. */
  args: string[];
  cwd: string;
}

export interface LaunchInput {
  profile: Pick<Profile, 'memoryMb' | 'extraJvmArgs'>;
  javaPath: string;
  gameJarPath: string;
  /** Absolute per-profile data directory, passed to the game via -Dmindustry.data.dir. */
  dataDirAbs: string;
  /** Absolute working directory, separate from the data directory. */
  workDirAbs: string;
}

/**
 * Builds the argv for `java`. The data-dir property is read by Mindustry's
 * ClientLauncher.setup() (source: core/src/mindustry/ClientLauncher.java).
 */
export function buildLaunchPlan(input: LaunchInput): LaunchPlan {
  for (const [label, p] of [
    ['java executable', input.javaPath],
    ['game JAR', input.gameJarPath],
    ['data directory', input.dataDirAbs],
    ['working directory', input.workDirAbs],
  ] as const) {
    if (!isAbsolutePath(p)) throw new LauncherError('invalid-profile', `${label} must be an absolute path`);
  }
  return {
    program: input.javaPath,
    args: [
      `-Xmx${input.profile.memoryMb}m`,
      ...input.profile.extraJvmArgs,
      `-Dmindustry.data.dir=${input.dataDirAbs}`,
      '-jar',
      input.gameJarPath,
    ],
    cwd: input.workDirAbs,
  };
}

const SECRET_ARG_RE = /(token|password|passwd|secret|apikey|api_key|authorization)=/i;

/** Quoted, human-readable command for diagnostics. Display only; never executed. */
export function formatCommandForDisplay(plan: LaunchPlan, homeDirs: readonly string[] = []): string {
  const redactHome = (s: string): string => {
    let out = s;
    for (const home of homeDirs) {
      if (home.length > 1) out = out.split(home).join('~');
    }
    return out;
  };
  const quote = (s: string): string => (/[\s"'$`\\]/.test(s) ? `"${s.replace(/(["\\$`])/g, '\\$1')}"` : s);
  const parts = [plan.program, ...plan.args].map((arg) => {
    const safe = SECRET_ARG_RE.test(arg) ? `${arg.split('=')[0]}=<redacted>` : arg;
    return quote(redactHome(safe));
  });
  return parts.join(' ');
}
