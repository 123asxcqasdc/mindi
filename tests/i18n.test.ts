import { describe, expect, it } from 'vitest';
import { MESSAGES, detectLocale, translate } from '../src/core';

describe('localization', () => {
  it('ru and en define exactly the same keys', () => {
    expect(Object.keys(MESSAGES.ru).sort()).toEqual(Object.keys(MESSAGES.en).sort());
  });

  it('no translation is empty', () => {
    for (const locale of ['ru', 'en'] as const) {
      for (const [key, value] of Object.entries(MESSAGES[locale])) {
        expect(value.trim().length, key).toBeGreaterThan(0);
      }
    }
  });

  it('detects Russian and English from system languages, defaulting to English', () => {
    expect(detectLocale(['ru-RU', 'en-US'])).toBe('ru');
    expect(detectLocale(['de-DE', 'en-GB'])).toBe('en');
    expect(detectLocale(['de-DE'])).toBe('en');
    expect(translate('ru', 'button.play')).toBe('Играть');
  });
});
