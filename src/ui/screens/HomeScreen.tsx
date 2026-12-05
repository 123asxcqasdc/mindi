import { useT } from '../i18n-context';

/** Home shows the honest state: no news source yet, no installed game, Play disabled. */
export function HomeScreen() {
  const t = useT();
  return (
    <section className="screen" aria-labelledby="home-title">
      <h1 id="home-title">{t('nav.home')}</h1>
      <div className="card">
        <h2>{t('home.news-title')}</h2>
        <p className="muted">{t('home.news-empty')}</p>
      </div>
      <div className="card">
        <p>{t('home.no-version')}</p>
      </div>
    </section>
  );
}
