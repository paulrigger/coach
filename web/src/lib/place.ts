// Ort des Tages auf dem Gerät: automatisch (Heimnetz → zuhause, sonst unterwegs) oder heute von Hand gewählt.
// Dazu die Dabei-Auswahl für unterwegs. Beides gilt nur für den laufenden Tag; die letzte Auswahl wird vorgeschlagen.
import type { DayLocation } from '../../../src/shared/types.ts';
import { api } from './api.ts';
import { kv } from './idb.ts';

export const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Vienna', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

interface Manual { date: string; location: DayLocation }
interface Carry { date: string; ids: number[] }
export interface PlaceState {
  location: DayLocation;
  /** auto = aus dem Netz erkannt, manual = heute von Hand gewählt, offline = letzter bekannter Stand. */
  how: 'auto' | 'manual' | 'offline';
  /** Dabei-Auswahl heute bestätigt (sonst Aufforderung zeigen). */
  carryConfirmed: boolean;
  carry: number[];
}

export async function loadPlace(): Promise<PlaceState> {
  const d = today();
  const manual = await kv.get<Manual>('place:manual');
  const carry = await kv.get<Carry>('place:carry');
  const carryState = { carryConfirmed: carry?.date === d, carry: carry?.ids ?? [] };
  if (manual?.date === d) return { location: manual.location, how: 'manual', ...carryState };
  try {
    const { home } = await api.where();
    const location: DayLocation = home ? 'home' : 'away';
    await kv.set('place:last', location);
    return { location, how: 'auto', ...carryState };
  } catch {
    const last = (await kv.get<DayLocation>('place:last')) ?? 'home';
    return { location: last, how: 'offline', ...carryState };
  }
}

/** Von Hand gewählt: gilt bis Mitternacht. „auto“ hebt die Wahl auf. */
export async function setManual(location: DayLocation | 'auto') {
  if (location === 'auto') await kv.set('place:manual', null);
  else await kv.set('place:manual', { date: today(), location } satisfies Manual);
}

export async function confirmCarry(ids: number[]) {
  await kv.set('place:carry', { date: today(), ids } satisfies Carry);
}
