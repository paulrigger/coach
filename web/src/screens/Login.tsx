import { useState } from 'react';
import { api } from '../lib/api.ts';

export function Login({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api.login(pw);
      onDone();
    } catch (x) {
      setErr(x instanceof Error ? x.message : 'Fehler');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="screen pad login">
      <div className="mono label">COACH</div>
      <h1 className="display huge">ANMELDEN</h1>
      <form onSubmit={submit} className="stack">
        <label className="mono label" htmlFor="pw">PASSWORT</label>
        <input id="pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <p className="mono small warn">{err}</p>}
        <button className="btn btn-paper" type="submit" disabled={busy || !pw}>ANMELDEN →</button>
      </form>
    </div>
  );
}
