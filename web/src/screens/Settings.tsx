import { useState } from 'react';
import type { Bootstrap, Equipment } from '../../../src/shared/types.ts';
import { api } from '../lib/api.ts';

interface Props { boot: Bootstrap & { cached: boolean }; reload: () => void; onLogout: () => void; onBack: () => void }

export function Settings({ boot, reload, onLogout, onBack }: Props) {
  const [err, setErr] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newLoc, setNewLoc] = useState<'home' | 'gym' | 'away'>('home');
  const [newKg, setNewKg] = useState('');
  const offline = boot.cached;

  const run = async (fn: () => Promise<unknown>) => {
    setErr(null);
    try { await fn(); reload(); } catch (e) {
      setErr(e instanceof Error && e.message !== 'offline' ? e.message : 'Nur mit Verbindung änderbar');
    }
  };

  const rename = (e: Equipment) => {
    const name = window.prompt('Name des Geräts', e.name);
    if (name && name.trim() && name !== e.name) void run(() => api.saveEquipment(e.id, { name: name.trim() }));
  };
  const editWeights = (e: Equipment) => {
    const raw = window.prompt('Verfügbare Gewichte in kg (Komma)', e.weights_kg.join(', '));
    if (raw === null) return;
    const list = raw.split(',').map((x) => Number(x.trim())).filter((x) => x > 0);
    void run(() => api.saveEquipment(e.id, { weights_kg: list }));
  };

  const add = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const weights = newKg.split(',').map((x) => Number(x.trim())).filter((x) => x > 0);
    await run(() => api.addEquipment({ name: newName.trim(), location: newLoc, weights_kg: weights }));
    setNewName('');
    setNewKg('');
  };

  return (
    <div className="screen">
      <button className="link mono" onClick={onBack}>← HEUTE</button>
      <h1 className="display huge">GERÄTE</h1>
      <p className="mono small dim">Ein abgewähltes Gerät löscht nichts. Workouts, die es brauchen, werden nur ausgeblendet.</p>
      {offline && <p className="mono small warn">OFFLINE · ÄNDERUNGEN NUR MIT VERBINDUNG</p>}
      {err && <p className="mono small warn">{err}</p>}
      {boot.equipment.map((e) => (
        <div key={e.id} className="erow">
          <button className="erow-name" onClick={() => rename(e)}>
            <span className="display">{e.name}</span>
            <span className="mono small dim">{e.location === 'home' ? 'ZUHAUSE' : e.location === 'gym' ? 'STUDIO' : 'UNTERWEGS'}
              {e.weights_kg.length ? ` · ${e.weights_kg.join('/')} KG` : ''}</span>
          </button>
          {e.weights_kg.length > 0 && <button className="btn btn-small" onClick={() => editWeights(e)} disabled={offline}>KG</button>}
          <button className={`btn btn-small ${e.active ? 'btn-paper' : ''}`} onClick={() => run(() => api.saveEquipment(e.id, { active: !e.active }))}
            disabled={offline} aria-pressed={e.active}>{e.active ? 'AN' : 'AUS'}</button>
        </div>
      ))}

      <form className="stack pad" onSubmit={add}>
        <div className="mono label">NEUES GERÄT</div>
        <input placeholder="Name" value={newName} onChange={(e) => setNewName(e.target.value)} required />
        <select value={newLoc} onChange={(e) => setNewLoc(e.target.value as 'home' | 'gym' | 'away')}>
          <option value="home">Zuhause</option><option value="gym">Studio</option><option value="away">Unterwegs</option>
        </select>
        <input placeholder="Gewichte kg, z. B. 12, 16, 20 (optional)" value={newKg} onChange={(e) => setNewKg(e.target.value)} />
        <button className="btn btn-ghost" type="submit" disabled={offline || !newName.trim()}>HINZUFÜGEN</button>
      </form>

      <button className="btn btn-ghost pad" onClick={async () => { await api.logout().catch(() => {}); onLogout(); }}>ABMELDEN</button>
    </div>
  );
}
