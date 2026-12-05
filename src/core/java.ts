import { LauncherError } from './errors';

/** Parses `java -version` output (it goes to stderr). Handles 1.8.x and 9+ styles. */
export function parseJavaVersionOutput(text: string): { major: number; raw: string } {
  const m = /version "([^"]+)"/.exec(text);
  if (!m) throw new LauncherError('java-missing', 'Could not read the Java version output');
  const raw = m[1]!;
  const legacy = /^1\.(\d+)\./.exec(raw);
  if (legacy) return { major: Number(legacy[1]), raw };
  const modern = /^(\d+)/.exec(raw);
  if (!modern) throw new LauncherError('java-missing', 'Unrecognised Java version string');
  return { major: Number(modern[1]), raw };
}

export interface JavaRequirement {
  minMajor: number;
  /** Where the requirement was verified. Only what was actually read from source is recorded here. */
  verifiedAgainst: string;
}

/**
 * Minimum Java major version per game build. Only ranges verified against the
 * upstream source are listed; anything else returns null and the UI must say so.
 */
export function javaRequirementForStable(version: string): JavaRequirement | null {
  const m = /^(\d+)\.(\d+)$/.exec(version);
  if (!m) return null;
  const major = Number(m[1]);
  if (major >= 160) {
    return { minMajor: 17, verifiedAgainst: 'Anuken/Mindustry v160.8 build.gradle (targetCompatibility 17)' };
  }
  return null;
}

export type JavaCompatibility =
  | { status: 'ok'; detected: number }
  | { status: 'too-old'; detected: number; required: number }
  | { status: 'unknown-requirement'; detected: number };

export function checkJava(detectedMajor: number, requirement: JavaRequirement | null): JavaCompatibility {
  if (!requirement) return { status: 'unknown-requirement', detected: detectedMajor };
  if (detectedMajor < requirement.minMajor) {
    return { status: 'too-old', detected: detectedMajor, required: requirement.minMajor };
  }
  return { status: 'ok', detected: detectedMajor };
}
