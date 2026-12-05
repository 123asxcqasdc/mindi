import { useCallback, useEffect, useState } from 'react';
import { useT, useLocale } from '../i18n-context';
import { api, toCmdError, type Channel, type CmdError, type ReleaseEntry } from '../lib/api';
import { describeError } from '../lib/errors';
import { formatDate, formatMB, formatSpeed, fill } from '../lib/format';
import type { Launcher } from '../lib/useLauncher';

export function VersionsScreen({ launcher }: { launcher: Launcher }) {
  const t = useT();
  const locale = useLocale();
  const [channel, setChannel] = useState<Channel>('stable');
  const [items, setItems] = useState<ReleaseEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState<CmdError | null>(null);
  const [cached, setCached] = useState(false);

  const load = useCallback((force: boolean) => {
    setLoading(true);
    api
      .listReleases(channel, force)
      .then((r) => {
        setItems(r.items);
        setCached(r.fromCache);
        setNote(r.error);
      })
      .catch((e: unknown) => setNote(toCmdError(e)))
      .finally(() => setLoading(false));
  }, [channel]);

  useEffect(() => {
    load(false);
  }, [load]);

  const installedKeys = new Set(launcher.installed.map((v) => v.key));
  const dl = launcher.download;

  return (
    <section className="screen" aria-labelledby="versions-title">
      <h1 id="versions-title">{t('versions.title')}</h1>

      <div className="row" role="tablist">
        <button type="button" role="tab" aria-selected={channel === 'stable'} className={channel === 'stable' ? 'tab active' : 'tab'} onClick={() => setChannel('stable')}>
          {t('versions.stable')}
        </button>
        <button type="button" role="tab" aria-selected={channel === 'bleeding-edge'} className={channel === 'bleeding-edge' ? 'tab active' : 'tab'} onClick={() => setChannel('bleeding-edge')}>
          {t('versions.be')}
        </button>
        <button type="button" onClick={() => load(true)} disabled={loading}>
          {t('versions.refresh')}
        </button>
      </div>

      {cached && <p className="muted">{t('versions.cached')}</p>}
      {note && (
        <p role="alert" className="error">
          {describeError(note, locale)}
        </p>
      )}

      <div className="card">
        {items.length === 0 && !loading && <p className="muted">{t('versions.none')}</p>}
        <ul className="list-plain">
          {items.map((r) => {
            const isInstalled = installedKeys.has(r.key);
            const isDownloading = dl?.key === r.key;
            return (
              <li key={r.key} className="release-card">
                <div>
                  <strong className="mono">{r.label}</strong>{' '}
                  <span className="muted">{formatDate(r.publishedAt, locale)}</span>
                  {r.prerelease && <span className="badge warn">prerelease</span>}
                  <div className="muted small">
                    {r.jarName} · {formatMB(r.size)} · {r.sha256 ? 'SHA-256' : t('error.no-checksum')}
                  </div>
                  {isDownloading && dl && (
                    <div className="progress-wrap">
                      <progress value={dl.received} max={dl.total ?? undefined} />
                      <span className="muted small">
                        {formatMB(dl.received)}
                        {dl.total ? ` / ${formatMB(dl.total)}` : ''} · {t('home.speed')} {formatSpeed(dl.speed)}
                      </span>
                      <button type="button" onClick={() => void launcher.cancelDownload()}>
                        {t('versions.cancel')}
                      </button>
                    </div>
                  )}
                </div>
                <div>
                  {isInstalled ? (
                    <span className="badge">{t('versions.installed')}</span>
                  ) : (
                    <button type="button" disabled={launcher.busy || dl !== null || !r.sha256} onClick={() => void launcher.install(r.key)}>
                      {t('versions.install')}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <h2>{t('versions.installed-title')}</h2>
      <div className="card">
        {launcher.installed.length === 0 && <p className="muted">{t('home.no-version')}</p>}
        <ul className="list-plain">
          {launcher.installed.map((v) => (
            <li key={v.key} className="release-row">
              <span className="mono">{v.label}</span>
              <span className="muted small">{formatMB(v.size)}</span>
              <button type="button" disabled={launcher.busy || dl !== null} onClick={() => void launcher.deleteVersion(v.key)}>
                {t('versions.delete')}
              </button>
            </li>
          ))}
        </ul>
        <p className="muted small">{t('versions.delete-note')}</p>
      </div>
      {launcher.error && (
        <p role="alert" className="error">
          {describeError(launcher.error, locale)}
        </p>
      )}
      <p className="muted small">{fill('{count}', { count: items.length })}</p>
    </section>
  );
}
