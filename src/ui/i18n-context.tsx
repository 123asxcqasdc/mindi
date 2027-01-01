import { createContext, useCallback, useContext, type ReactNode } from 'react';
import { translate, type Locale, type MessageKey } from '../core';

const LocaleContext = createContext<Locale>('en');

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}

/** Returns a translator that only changes identity when the locale changes, so it is safe in effect deps. */
export function useT(): (key: MessageKey) => string {
  const locale = useContext(LocaleContext);
  return useCallback((key: MessageKey) => translate(locale, key), [locale]);
}
