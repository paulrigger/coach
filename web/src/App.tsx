import { useCallback, useEffect, useState } from 'react';
import type { Bootstrap, Workout } from '../../src/shared/types.ts';
import { api, AuthError, type WeatherInfo } from './lib/api.ts';
import { WeatherChips } from './lib/wx.tsx';
import { activeSessions, flushSync, type SessionRecord } from './lib/sessions.ts';
import { Login } from './screens/Login.tsx';
import { Today } from './screens/Today.tsx';
import { WorkoutList, WorkoutDetail } from './screens/Workouts.tsx';
import { History } from './screens/History.tsx';
import { Settings } from './screens/Settings.tsx';
import { Runner } from './screens/Runner.tsx';
import { kv, sessions } from './lib/idb.ts';

type View =
  | { name: 'today' }
  | { name: 'workouts' }
  | { name: 'detail'; workout: Workout }
  | { name: 'history' }
  | { name: 'settings' }
  | { name: 'run'; uuid: string };

type Auth = 'checking' | 'login' | 'ok';

export function App() {
  const [auth, setAuth] = useState<Auth>('checking');
  const [boot, setBoot] = useState<(Bootstrap & { cached: boolean }) | null>(null);
  const [view, setView] = useState<View>({ name: 'today' });
  const [resume, setResume] = useState<SessionRecord | null>(null);
  const [tick, setTick] = useState(0);
  const [pending, setPending] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);
  const [wx, setWx] = useState<WeatherInfo | null>(null);

  const loadBoot = useCallback(async () => {
    try {
      setBoot(await api.bootstrap());
      setAuth('ok');
    } catch (e) {
      if (e instanceof AuthError) setAuth('login');
      else {
        const cached = await kv.get<Bootstrap>('bootstrap');
        if (cached) { setBoot({ ...cached, cached: true }); setAuth('ok'); }
      }
    }
  }, []);

  const refreshResume = useCallback(async () => {
    const act = await activeSessions();
    setResume(act[0] ?? null);
    const unsynced = (await sessions.all()).filter((s) => s.finished_at && !s.synced).length;
    setPending(unsynced);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const st = await api.authStatus();
        if (st.required && !st.ok) return setAuth('login');
      } catch { /* offline: lokal weitermachen */ }
      await loadBoot();
    })();
  }, [loadBoot]);

  useEffect(() => {
    if (auth !== 'ok') return;
    void refreshResume();
    const sync = async () => { await flushSync(); await refreshResume(); };
    void sync();
    const id = setInterval(sync, 30_000);
    const on = () => { setOnline(true); void sync(); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { clearInterval(id); window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [auth, refreshResume]);

  // Wetter für Kopfzeile und Heute: beim Start, alle 15 min und nach Änderungen (z. B. neuer Standort).
  useEffect(() => {
    if (auth !== 'ok') return;
    const get = () => api.weather().then(setWx).catch(() => {});
    void get();
    const id = setInterval(get, 15 * 60_000);
    return () => clearInterval(id);
  }, [auth, tick]);

  const changed = () => { setTick((t) => t + 1); void refreshResume(); };
  const reloadBoot = () => { void loadBoot().then(changed); };

  if (auth === 'checking') return <div className="screen pad"><p className="mono dim">COACH LÄDT …</p></div>;
  if (auth === 'login') return <Login onDone={() => { setAuth('checking'); void loadBoot(); }} />;
  if (!boot) return <div className="screen pad"><p className="mono warn">Keine Verbindung und noch keine Daten auf diesem Gerät.</p></div>;

  if (view.name === 'run') {
    return (
      <Runner
        key={view.uuid}
        uuid={view.uuid}
        boot={boot}
        onExit={() => { setView({ name: 'today' }); changed(); }}
        onExercisesChanged={reloadBoot}
      />
    );
  }

  const tab = view.name === 'detail' ? 'workouts' : view.name;
  return (
    <div className="app">
      <div className="topline mono small">
        {/* Nur Abweichungen zeigen: offline oder nicht synchron. Online ist der Normalfall. */}
        <span className={online && !boot.cached ? '' : 'warn'}>
          {[online && !boot.cached ? '' : 'OFFLINE', pending ? `${pending} NICHT SYNCHRON` : ''].filter(Boolean).join(' · ')}
        </span>
        <span className="topline-right">
          {wx?.data && <WeatherChips w={wx.data} />}
          <button className="link mono" onClick={() => setView({ name: 'settings' })} aria-label="Einstellungen">⚙</button>
        </span>
      </div>
      <main className="content">
        {view.name === 'today' && (
          <Today boot={boot} open={(w) => setView({ name: 'detail', workout: w })}
            resume={resume} onResume={() => resume && setView({ name: 'run', uuid: resume.uuid })} refreshKey={tick} wx={wx} />
        )}
        {view.name === 'workouts' && <WorkoutList boot={boot} open={(w) => setView({ name: 'detail', workout: w })} onChanged={reloadBoot} />}
        {view.name === 'detail' && (
          <WorkoutDetail boot={boot} w={view.workout} onBack={() => setView({ name: 'workouts' })} onRun={(uuid) => setView({ name: 'run', uuid })} />
        )}
        {view.name === 'history' && <History refreshKey={tick} />}
        {view.name === 'settings' && (
          <Settings boot={boot} reload={reloadBoot} onBack={() => setView({ name: 'today' })} onLogout={() => setAuth('login')} />
        )}
      </main>
      {view.name !== 'settings' && (
        <nav className="tabbar" aria-label="Hauptnavigation">
          {([['today', 'HEUTE'], ['workouts', 'WORKOUTS'], ['history', 'VERLAUF']] as const).map(([key, label]) => (
            <button key={key} className={`mono ${tab === key ? 'on' : ''}`} aria-current={tab === key ? 'page' : undefined}
              onClick={() => setView({ name: key } as View)}>{label}</button>
          ))}
        </nav>
      )}
    </div>
  );
}
