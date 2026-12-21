// Wetter-Symbole (Strich, currentColor, keine Füllflächen) und Kurztexte für Kopfzeile und Heute.
import { wmoLabel, type WeatherNow } from '../../../src/shared/weather.ts';

type Kind = ReturnType<typeof wmoLabel>['icon'];

const CLOUD = 'M7 17h10a4 4 0 0 0 0-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 17z';

export function WxIcon({ kind, size = 18 }: { kind: Kind; size?: number }) {
  const p = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'square' as const };
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" {...p}>
      {kind === 'sun' && (<>
        <circle cx="12" cy="12" r="4.5" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
          <line key={a} x1="12" y1="2" x2="12" y2="4.5" transform={`rotate(${a} 12 12)`} />
        ))}
      </>)}
      {kind === 'cloud' && <path d={CLOUD} />}
      {kind === 'fog' && (<><path d="M7 13a5 5 0 0 1 9.6-2" /><line x1="4" y1="16" x2="20" y2="16" /><line x1="6" y1="20" x2="18" y2="20" /></>)}
      {kind === 'rain' && (<><path d={CLOUD} transform="translate(0 -3)" /><line x1="9" y1="17" x2="8" y2="21" /><line x1="13" y1="17" x2="12" y2="21" /><line x1="17" y1="17" x2="16" y2="21" /></>)}
      {kind === 'snow' && (<><path d={CLOUD} transform="translate(0 -3)" /><circle cx="8.5" cy="19" r="0.6" /><circle cx="12.5" cy="20.5" r="0.6" /><circle cx="16.5" cy="19" r="0.6" /></>)}
      {kind === 'storm' && (<><path d={CLOUD} transform="translate(0 -3)" /><path d="M13 15l-3 4h4l-2 4" /></>)}
    </svg>
  );
}

export function SunsetIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="square">
      <path d="M6 16a6 6 0 0 1 12 0" />
      <line x1="2" y1="16" x2="22" y2="16" />
      <line x1="12" y1="3" x2="12" y2="7" /><path d="M10 5.5l2 2 2-2" />
      <line x1="5" y1="20" x2="19" y2="20" />
    </svg>
  );
}

/** Zeit bis Sonnenuntergang kurz: „2,4 H“, „35 MIN“ oder „DUNKEL“. */
export function sunsetShort(w: WeatherNow, now = Date.now()): string {
  const min = Math.round((w.sunsetMs - now) / 60_000);
  if (min <= 0) return 'DUNKEL';
  if (min < 60) return `${min} MIN`;
  return `${(min / 60).toFixed(1).replace('.', ',')} H`;
}

/** Kopfzeile: Symbol, Temperatur, Stunden bis Sonnenuntergang. */
export function WeatherChips({ w }: { w: WeatherNow }) {
  const wl = wmoLabel(w.code);
  const sun = sunsetShort(w);
  return (
    <span className="wx-chips mono" role="img" aria-label={`${wl.label}, ${Math.round(w.tempC)} Grad, Sonnenuntergang: ${sun}`}>
      <span className="wx-chip"><WxIcon kind={wl.icon} /> {Math.round(w.tempC)}°</span>
      <span className="wx-chip"><SunsetIcon /> {sun}</span>
    </span>
  );
}
