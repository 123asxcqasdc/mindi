import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n-context';
import { api } from '../lib/api';

/** Shows the backend ring buffer. Polls only while this screen is open. */
export function LogsScreen() {
  const t = useT();
  const [lines, setLines] = useState<string[]>([]);
  const boxRef = useRef<HTMLPreElement>(null);

  useEffect(() => {
    let active = true;
    const pull = () =>
      api
        .getLogs()
        .then((l) => {
          if (active) setLines(l);
        })
        .catch(() => undefined);
    void pull();
    const timer = window.setInterval(pull, 2000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const el = boxRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines]);

  return (
    <section className="screen log-screen" aria-labelledby="logs-title">
      <div className="row">
        <h1 id="logs-title">{t('logs.title')}</h1>
        <button type="button" onClick={() => void api.clearLogs().then(() => setLines([]))}>
          {t('logs.clear')}
        </button>
      </div>
      <pre ref={boxRef} className="log-box mono" tabIndex={0}>
        {lines.length === 0 ? t('logs.empty') : lines.join('\n')}
      </pre>
    </section>
  );
}
