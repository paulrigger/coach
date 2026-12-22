// Austausch und Pläne im Tab Workouts: JSON einfügen → prüfen → als Entwurf speichern; alles exportieren; Pläne aktivieren.
import { useEffect, useState } from 'react';
import { api, type ImportCheck, type PlanView } from '../lib/api.ts';
import { planLine } from '../../../src/shared/format.ts';

/** API-Fehler mit Liste (400 beim Import) lesbar machen. */
const errText = (e: unknown) => (e instanceof Error && e.message !== 'offline' ? e.message : 'Nur mit Verbindung möglich');

export function ImportPanel({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const [check, setCheck] = useState<ImportCheck | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const parse = (): unknown | null => {
    try { return JSON.parse(text); } catch (e) {
      setCheck({ ok: false, errors: [`Kein gültiges JSON: ${(e as Error).message}`], warnings: [] });
      return null;
    }
  };
  const preview = async () => {
    setMsg(null);
    const p = parse();
    if (p === null) return;
    setBusy(true);
    try { setCheck(await api.importPreview(p)); } catch (e) { setMsg(errText(e)); } finally { setBusy(false); }
  };
  const save = async () => {
    const p = parse();
    if (p === null) return;
    setBusy(true);
    try {
      const r = await api.importSave(p);
      setMsg(`Gespeichert als Entwurf: ${r.created.workouts} Workouts, ${r.created.exercises} Übungen, ${r.created.plans} Pläne.`);
      setText(''); setCheck(null); onDone();
    } catch (e) { setMsg(errText(e)); } finally { setBusy(false); }
  };

  return (
    <section className="transfer stack pad" aria-label="Import">
      <div className="mono label">IMPORT · JSON EINFÜGEN</div>
      <textarea className="mono transfer-text" rows={8} value={text} spellCheck={false}
        onChange={(e) => { setText(e.target.value); setCheck(null); }} placeholder='{ "version": 1, "workouts": [ … ] }' />
      <div className="row-gap">
        <button className="btn btn-ghost" onClick={onClose}>SCHLIESSEN</button>
        <button className="btn btn-ghost" onClick={preview} disabled={busy || !text.trim()}>PRÜFEN</button>
        <button className="btn btn-paper" onClick={save} disabled={busy || !check?.ok}>SPEICHERN</button>
      </div>
      {check && !check.ok && (
        <ul className="mono small transfer-list warn">{check.errors.map((e, i) => <li key={i}>{e}</li>)}</ul>
      )}
      {check?.ok && check.summary && (
        <div className="mono small transfer-list">
          <div>OK · {check.summary.workouts.length} WORKOUTS · {check.summary.newExercises.length} NEUE ÜBUNGEN · {check.summary.plans.length} PLÄNE</div>
          {check.summary.workouts.length > 0 && <div className="dim">{check.summary.workouts.join(' · ')}</div>}
          {check.summary.newExercises.length > 0 && <div className="dim">NEU: {check.summary.newExercises.join(' · ')}</div>}
          {check.summary.plans.length > 0 && <div className="dim">PLAN: {check.summary.plans.join(' · ')}</div>}
        </div>
      )}
      {check && check.warnings.length > 0 && (
        <ul className="mono small transfer-list dim">{check.warnings.map((e, i) => <li key={i}>{e}</li>)}</ul>
      )}
      {msg && <p className="mono small">{msg}</p>}
    </section>
  );
}

export async function exportToFile(): Promise<string> {
  const data = await api.exportAll();
  const text = JSON.stringify(data, null, 2);
  const date = new Date().toISOString().slice(0, 10);
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = `coach-export-${date}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  try { await navigator.clipboard.writeText(text); return 'Export geladen und in die Zwischenablage kopiert.'; } catch { return 'Export geladen.'; }
}

const fmtDate = (d: string | null) => (d ? d.split('-').reverse().join('.') : '');

export function PlansSection({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const [plans, setPlans] = useState<PlanView[] | null>(null);
  const [open, setOpen] = useState<Record<number, boolean>>({});
  /** Zugeklappte Gruppen: 'plans' = ganze Liste, sonst der Status. Standard: alles offen. */
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const load = () => api.plans().then(setPlans).catch(() => setPlans(null));
  useEffect(() => { void load(); }, [refreshKey]);
  if (!plans || plans.length === 0) return null;
  const set = async (p: PlanView, status: 'active' | 'paused') => {
    try { await api.setPlanStatus(p.id, status); await load(); onChanged(); } catch { /* offline */ }
  };
  const word = { draft: 'ENTWURF', active: 'AKTIV', paused: 'PAUSIERT' } as Record<string, string>;
  const toggle = (id: number) => setOpen((o) => ({ ...o, [id]: !o[id] }));
  const flip = (key: string) => setClosed((c) => ({ ...c, [key]: !c[key] }));
  const groups: { key: 'active' | 'draft' | 'paused'; title: string }[] = [
    { key: 'active', title: 'AKTIV' }, { key: 'draft', title: 'ENTWURF' }, { key: 'paused', title: 'PAUSIERT' },
  ];
  const renderPlan = (p: PlanView) => (
    <div key={p.id} className="wrow">
      <div className="wrow-main">
        <span className="display wrow-title">{p.name}</span>
        <span className="mono small dim">{word[p.status] ?? p.status}{p.valid_from || p.valid_to ? ` · ${fmtDate(p.valid_from)}–${fmtDate(p.valid_to)}` : ''}</span>
        <span className="mono small dim">{p.workouts.map((w) => w.name).join(' · ')}</span>
      </div>
      <div className="row-gap plan-actions">
        <button className="btn btn-small" onClick={() => toggle(p.id)} aria-expanded={!!open[p.id]}>{open[p.id] ? 'DETAILS ZU' : 'DETAILS'}</button>
        {p.status !== 'active'
          ? <button className="btn btn-small btn-paper" onClick={() => set(p, 'active')}>AKTIVIEREN</button>
          : <button className="btn btn-small" onClick={() => set(p, 'paused')}>PAUSIEREN</button>}
      </div>
      {open[p.id] && (
        <div className="plan-details">
          {p.workouts.map((w) => (
            <div key={w.id} className="plan-workout">
              <span className="display">{w.name}</span>
              {w.items.length === 0 && <span className="mono small dim">Ohne Übungen</span>}
              {w.items.map((it) => (
                <span key={it.position} className="mono small plan-item">
                  {it.exercise ?? it.label ?? '—'}{it.label && it.exercise ? ` (${it.label})` : ''} · {planLine(it)}
                </span>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
  return (
    <section>
      <button className="section-head mono label group-head" onClick={() => flip('plans')} aria-expanded={!closed.plans}>
        PLÄNE · {plans.length} <span aria-hidden="true">{closed.plans ? '▸' : '▾'}</span>
      </button>
      {!closed.plans && groups.map((g) => {
        const list = plans.filter((p) => p.status === g.key);
        if (list.length === 0) return null;
        return (
          <div key={g.key}>
            <button className="section-head mono label group-head sub" onClick={() => flip(g.key)} aria-expanded={!closed[g.key]}>
              {g.title} · {list.length} <span aria-hidden="true">{closed[g.key] ? '▸' : '▾'}</span>
            </button>
            {!closed[g.key] && list.map(renderPlan)}
          </div>
        );
      })}
    </section>
  );
}
