import { useState } from 'react';

interface Props {
  onCancel: () => void;
  onSave: (fin: { rpe: number | null; rating: 'up' | 'down' | null; stars: number | null; note: string | null }) => void;
}

/** Abschluss: RPE 1–10, Daumen hoch/runter, Sterne 1–5 (wie gut es sich anfühlte), optionale Notiz. */
export function FinishPanel({ onCancel, onSave }: Props) {
  const [rpe, setRpe] = useState<number | null>(null);
  const [rating, setRating] = useState<'up' | 'down' | null>(null);
  const [stars, setStars] = useState<number | null>(null);
  const [note, setNote] = useState('');
  return (
    <div className="sheet-backdrop" onClick={onCancel}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Training abschließen">
        <div className="sheet-head">
          <span className="mono label">ABSCHLUSS</span>
          <button className="link mono" onClick={onCancel}>[X]</button>
        </div>
        <div className="mono label">RPE (ANSTRENGUNG 1–10)</div>
        <div className="rpe-grid">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button key={n} className={`chip mono ${rpe === n ? 'on' : ''}`} onClick={() => setRpe(n)} aria-pressed={rpe === n}>{n}</button>
          ))}
        </div>
        <div className="mono label">WIE WAR'S</div>
        <div className="row-gap">
          <button className={`chip wide mono ${rating === 'up' ? 'on' : ''}`} onClick={() => setRating('up')}>▲ GUT</button>
          <button className={`chip wide mono ${rating === 'down' ? 'on' : ''}`} onClick={() => setRating('down')}>▼ NICHT GUT</button>
        </div>
        <div className="mono label">WIE GUT HAT ES SICH ANGEFÜHLT</div>
        <div className="row-gap">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} className={`chip mono ${stars !== null && n <= stars ? 'on' : ''}`} onClick={() => setStars(stars === n ? null : n)}
              aria-label={`${n} von 5 Sternen`} aria-pressed={stars === n}>★</button>
          ))}
        </div>
        <label className="mono label">NOTIZ (OPTIONAL)</label>
        <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="btn btn-paper" onClick={() => onSave({ rpe, rating, stars, note })}>TRAINING SPEICHERN</button>
        <button className="btn btn-ghost" onClick={onCancel}>ZURÜCK ZUM TRAINING</button>
      </div>
    </div>
  );
}
