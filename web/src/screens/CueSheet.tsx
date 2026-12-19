import { useState } from 'react';
import { api } from '../lib/api.ts';
import type { Exercise } from '../../../src/shared/types.ts';

type Ex = Exercise | { name: string; cues: string[]; common_mistakes: string[]; video_url: string | null };

interface Props { ex: Ex; onClose: () => void; onSaved: () => void }

/** Übungshilfe. Der Timer läuft im Hintergrund weiter (Sheet ist nur ein Overlay). */
export function CueSheet({ ex, onClose, onSaved }: Props) {
  const isEx = 'id' in ex;
  const [editing, setEditing] = useState(false);
  const [cues, setCues] = useState(ex.cues.join('\n'));
  const [mistakes, setMistakes] = useState(ex.common_mistakes.join('\n'));
  const [video, setVideo] = useState(ex.video_url ?? '');
  const [err, setErr] = useState<string | null>(null);

  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${ex.name} technique`)}`;

  const save = async () => {
    if (!isEx) return;
    setErr(null);
    try {
      await api.saveExercise(ex.id, {
        cues: cues.split('\n').map((s) => s.trim()).filter(Boolean),
        common_mistakes: mistakes.split('\n').map((s) => s.trim()).filter(Boolean),
        video_url: video.trim() || null,
        video_checked_at: video.trim() ? new Date().toISOString().slice(0, 10) : null,
      });
      setEditing(false);
      onSaved();
    } catch (e) {
      setErr(e instanceof Error && e.message !== 'offline' ? e.message : 'Nur mit Verbindung bearbeitbar');
    }
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={ex.name}>
        <div className="sheet-head">
          <span className="mono label">ÜBUNGSHILFE</span>
          <button className="link mono" onClick={onClose} aria-label="Schließen">[X]</button>
        </div>
        <h2 className="display sheet-title">{ex.name}</h2>
        {editing ? (
          <div className="edit">
            <label className="mono label">STICHWORTE (MAX. 5, EINE ZEILE JE PUNKT)</label>
            <textarea value={cues} onChange={(e) => setCues(e.target.value)} rows={5} />
            <label className="mono label">TYPISCHE FEHLER (MAX. 2)</label>
            <textarea value={mistakes} onChange={(e) => setMistakes(e.target.value)} rows={2} />
            <label className="mono label">VIDEO-LINK (YOUTUBE, LEER = SUCHE)</label>
            <input value={video} onChange={(e) => setVideo(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
            {err && <p className="mono small warn">{err}</p>}
            <button className="btn btn-paper" onClick={save} disabled={!isEx}>SPEICHERN</button>
            <button className="btn btn-ghost" onClick={() => setEditing(false)}>ABBRECHEN</button>
          </div>
        ) : (
          <>
            <div className="mono label">AUSFÜHRUNG</div>
            <ul className="cue-list">
              {ex.cues.length === 0 && <li className="dim">Keine Stichworte hinterlegt</li>}
              {ex.cues.map((c) => <li key={c}><span className="mono">→</span> {c}</li>)}
            </ul>
            {ex.common_mistakes.length > 0 && (
              <>
                <div className="mono label">TYPISCHE FEHLER</div>
                <ul className="cue-list mistakes">
                  {ex.common_mistakes.map((c) => <li key={c}><span className="mono">✕</span> {c}</li>)}
                </ul>
              </>
            )}
            <a className="btn btn-paper" href={ex.video_url ?? searchUrl} target="_blank" rel="noopener noreferrer">
              {ex.video_url ? 'VIDEO →' : 'YOUTUBE-SUCHE →'}
            </a>
            {isEx && <button className="btn btn-ghost" onClick={() => setEditing(true)}>BEARBEITEN</button>}
            <p className="mono small dim center">TIMER LÄUFT WEITER · STICHWORTE OFFLINE</p>
          </>
        )}
      </div>
    </div>
  );
}
