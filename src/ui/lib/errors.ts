import { translate, MESSAGES, type Locale, type MessageKey } from '../../core';
import type { CmdError } from './api';

/** Localized text for a backend error. Falls back to the English developer message. */
export function describeError(e: CmdError, locale: Locale): string {
  const key = `error.${e.code}` as MessageKey;
  if (key in MESSAGES.en) return translate(locale, key);
  return e.message;
}
