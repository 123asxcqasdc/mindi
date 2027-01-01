/**
 * Redaction for diagnostic reports. Reports are generated locally and only
 * saved or shown to the user; nothing is sent automatically.
 */

const TOKEN_PATTERNS: RegExp[] = [
  /gh[pousr]_[A-Za-z0-9_]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /Bearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /((?:token|password|passwd|secret|api[_-]?key|authorization)\s*[=:]\s*)[^\s,;"']+/gi,
];

export interface RedactionContext {
  /** Absolute home directories (e.g. /home/alice, C:\Users\Alice). Replaced with "~". */
  homeDirs: readonly string[];
}

export interface RedactionResult {
  text: string;
  replacements: number;
}

export function redactText(input: string, ctx: RedactionContext): RedactionResult {
  let text = input;
  let replacements = 0;
  const count = (re: RegExp, to: string | ((...args: string[]) => string)): void => {
    text = text.replace(re, (...args: unknown[]) => {
      replacements += 1;
      return typeof to === 'string' ? to : to(...(args as string[]));
    });
  };
  for (const home of ctx.homeDirs) {
    if (home.length < 2) continue;
    const escaped = home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    count(new RegExp(escaped, 'gi'), '~');
  }
  for (const re of TOKEN_PATTERNS) {
    if (re.source.startsWith('((?:token')) {
      count(re, (_m: string, prefix: string) => `${prefix}<redacted>`);
    } else {
      count(re, '<redacted>');
    }
  }
  return { text, replacements };
}

export interface ReportSection {
  title: string;
  body: string;
}

export interface ReportPreview {
  text: string;
  replacements: number;
  sections: string[];
}

/** Builds the report text the user previews before saving. Sends nothing. */
export function buildReportPreview(sections: readonly ReportSection[], ctx: RedactionContext): ReportPreview {
  let replacements = 0;
  const parts: string[] = [];
  for (const s of sections) {
    const r = redactText(s.body, ctx);
    replacements += r.replacements;
    parts.push(`## ${s.title}\n${r.text.trimEnd()}\n`);
  }
  return { text: parts.join('\n'), replacements, sections: sections.map((s) => s.title) };
}
