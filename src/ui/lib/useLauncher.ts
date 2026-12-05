import { useCallback, useEffect, useRef, useState } from 'react';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { api, toCmdError, type CmdError, type DownloadEvent, type InstalledVersion, type Profile, type Store } from './api';

export interface DownloadState {
  key: string;
  received: number;
  total: number | null;
  speed: number;
}

export interface RunningState {
  profileId: string;
  pid: number;
}

/**
 * Holds the launcher state shared by screens: profiles, installed versions, download progress,
 * the running game and the last error. Every mutation goes through a backend command.
 */
export function useLauncher() {
  const [store, setStore] = useState<Store | null>(null);
  const [installed, setInstalled] = useState<InstalledVersion[]>([]);
  const [download, setDownload] = useState<DownloadState | null>(null);
  const [running, setRunning] = useState<RunningState | null>(null);
  const [error, setError] = useState<CmdError | null>(null);
  const [busy, setBusy] = useState(false);
  const lastSample = useRef<{ t: number; received: number } | null>(null);

  const reload = useCallback(async () => {
    const [s, i] = await Promise.all([api.listProfiles(), api.listInstalled()]);
    setStore(s);
    setInstalled(i);
  }, []);

  useEffect(() => {
    reload().catch((e: unknown) => setError(toCmdError(e)));
  }, [reload]);

  // Download progress comes from backend events. Speed is derived from the time between events.
  useEffect(() => {
    let active = true;
    let unlisten: UnlistenFn | undefined;
    listen<DownloadEvent>('download-progress', (ev) => {
      const p = ev.payload;
      if (p.phase === 'downloading') {
        const now = Date.now();
        const prev = lastSample.current;
        let speed = 0;
        if (prev && now > prev.t) speed = ((p.received - prev.received) * 1000) / (now - prev.t);
        lastSample.current = { t: now, received: p.received };
        setDownload({ key: p.key, received: p.received, total: p.total, speed });
        return;
      }
      lastSample.current = null;
      setDownload(null);
      if (p.phase === 'done') {
        reload().catch((e: unknown) => setError(toCmdError(e)));
      }
      if (p.phase === 'failed' && p.error) setError(p.error);
    }).then((f) => {
      if (active) unlisten = f;
      else f();
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [reload]);

  // While a game runs, check its status every few seconds so the UI knows when it has exited.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      api
        .runStatus(running.profileId)
        .then((pid) => {
          if (pid === null) setRunning(null);
        })
        .catch(() => setRunning(null));
    }, 4000);
    return () => window.clearInterval(timer);
  }, [running]);

  const run = useCallback(async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(toCmdError(e));
    } finally {
      setBusy(false);
    }
  }, []);

  const install = (key: string) =>
    run(async () => {
      setDownload({ key, received: 0, total: null, speed: 0 });
      lastSample.current = null;
      try {
        await api.installVersion(key);
      } finally {
        setDownload(null);
        await reload();
      }
    });

  const cancelDownload = () => run(() => api.cancelDownload());

  const deleteVersion = (key: string) =>
    run(async () => {
      await api.deleteVersion(key);
      await reload();
    });

  const launch = (profileId: string) =>
    run(async () => {
      const started = await api.launchProfile(profileId);
      setRunning({ profileId, pid: started.pid });
    });

  const saveProfile = (profile: Profile) =>
    run(async () => {
      setStore(await api.updateProfile(profile));
    });

  const createProfile = (name: string) =>
    run(async () => {
      setStore(await api.createProfile(name));
    });

  const deleteProfile = (id: string) =>
    run(async () => {
      setStore(await api.deleteProfile(id));
    });

  const setActive = (id: string) =>
    run(async () => {
      setStore(await api.setActiveProfile(id));
    });

  const clearError = () => setError(null);

  return {
    store,
    installed,
    download,
    running,
    error,
    busy,
    clearError,
    install,
    cancelDownload,
    deleteVersion,
    launch,
    saveProfile,
    createProfile,
    deleteProfile,
    setActive,
  };
}

export type Launcher = ReturnType<typeof useLauncher>;
