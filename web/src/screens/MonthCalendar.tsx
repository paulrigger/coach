// Monatskalender im Verlauf: pro Tag kleine Quadrate in der Farbe der Trainingsart. Tag antippen = Liste auf diesen Tag filtern.
import { useState } from 'react';
import { monthGrid } from '../../../src/shared/activity.ts';
import { CAT_LABEL } from '../lib/util.ts';

export interface DayMark { day: string; cat: string }

const MONTHS = ['JÄNNER', 'FEBRUAR', 'MÄRZ', 'APRIL', 'MAI', 'JUNI', 'JULI', 'AUGUST', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DEZEMBER'];
const WEEKDAYS = ['MO', 'DI', 'MI', 'DO', 'FR', 'SA', 'SO'];

export function MonthCalendar({ marks, today, selected, onSelect }: {
  marks: DayMark[]; today: string; selected: string | null; onSelect: (day: string | null) => void;
}) {
  const [ym, setYm] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) }));
  const shift = (d: number) => setYm(({ y, m }) => { const t = y * 12 + (m - 1) + d; return { y: Math.floor(t / 12), m: (t % 12) + 1 }; });
  const prefix = `${ym.y}-${String(ym.m).padStart(2, '0')}`;
  const byDay = new Map<string, string[]>();
  for (const k of marks) if (k.day.startsWith(prefix)) byDay.set(k.day, [...(byDay.get(k.day) ?? []), k.cat]);
  const cats = [...new Set(marks.filter((k) => k.day.startsWith(prefix)).map((k) => k.cat))];
  const count = [...byDay.values()].reduce((a, l) => a + l.length, 0);

  return (
    <section className="cal" aria-label="Monatskalender">
      <div className="cal-head">
        <button className="link mono" onClick={() => shift(-1)} aria-label="Vormonat">‹</button>
        <span className="mono cal-title">{MONTHS[ym.m - 1]} {ym.y} · {count} {count === 1 ? 'EINHEIT' : 'EINHEITEN'}</span>
        <button className="link mono" onClick={() => shift(1)} aria-label="Nächster Monat" disabled={prefix >= today.slice(0, 7)}>›</button>
      </div>
      <div className="cal-grid mono" role="grid">
        {WEEKDAYS.map((d) => <span key={d} className="cal-wd">{d}</span>)}
        {monthGrid(ym.y, ym.m).flat().map((day, i) => {
          if (!day) return <span key={`e${i}`} className="cal-day empty" />;
          const list = byDay.get(day) ?? [];
          const cls = ['cal-day', day === today ? 'today' : '', day === selected ? 'sel' : '', list.length ? 'has' : '', day > today ? 'future' : ''].join(' ');
          return (
            <button key={day} className={cls} disabled={!list.length} onClick={() => onSelect(day === selected ? null : day)}
              aria-label={`${Number(day.slice(8))}. ${list.length ? `${list.length} Einheiten: ${list.map((c) => CAT_LABEL[c] ?? c).join(', ')}` : 'frei'}`}
              aria-pressed={day === selected}>
              <span className="cal-num">{Number(day.slice(8))}</span>
              <span className="cal-dots">
                {list.slice(0, 3).map((c, j) => <i key={j} className="cal-dot" style={{ background: `var(--accent-${c})` }} />)}
                {list.length > 3 && <span className="cal-more">+</span>}
              </span>
            </button>
          );
        })}
      </div>
      {cats.length > 0 && (
        <div className="cal-legend mono small">
          {cats.map((c) => <span key={c}><i className="cal-dot" style={{ background: `var(--accent-${c})` }} /> {CAT_LABEL[c] ?? c}</span>)}
        </div>
      )}
    </section>
  );
}
