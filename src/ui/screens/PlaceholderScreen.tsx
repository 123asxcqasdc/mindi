import { useT } from '../i18n-context';
import type { MessageKey } from '../../core';

export function PlaceholderScreen({ titleKey }: { titleKey: MessageKey }) {
  const t = useT();
  return (
    <section className="screen" aria-labelledby="ph-title">
      <h1 id="ph-title">{t(titleKey)}</h1>
      <div className="card">
        <h2>{t('placeholder.title')}</h2>
        <p className="muted">{t('placeholder.body')}</p>
      </div>
    </section>
  );
}
