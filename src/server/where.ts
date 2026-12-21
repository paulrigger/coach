// Heimnetz-Erkennung am Server: Adressen der DDNS-Domain auflösen (5 min Cache) und mit der Absender-IP vergleichen.
import { promises as dns } from 'node:dns';
import type { FastifyRequest } from 'fastify';
import { clientIpOf, isHomeIp } from '../shared/where.ts';

const CACHE_MS = 5 * 60_000;
const cache = new Map<string, { at: number; addrs: string[] }>();

/** Domain, deren IP das Heimnetz ist. HOME_HOST in der .env, sonst der Host der Anfrage (Caddy reicht ihn durch). */
function homeHost(req: FastifyRequest): string | null {
  const h = process.env.HOME_HOST || String(req.headers.host ?? '').split(':')[0];
  return h && h.includes('.') && !/^[\d.]+$/.test(h) ? h : null;
}

async function resolveHome(host: string): Promise<string[]> {
  const c = cache.get(host);
  if (c && Date.now() - c.at < CACHE_MS) return c.addrs;
  const [a, aaaa] = await Promise.all([
    dns.resolve4(host).catch(() => [] as string[]),
    dns.resolve6(host).catch(() => [] as string[]),
  ]);
  const addrs = [...a, ...aaaa];
  if (addrs.length || !c) cache.set(host, { at: Date.now(), addrs });
  return addrs.length ? addrs : c?.addrs ?? [];
}

export async function whereIs(req: FastifyRequest): Promise<{ home: boolean; ip: string }> {
  const ip = clientIpOf(req.headers['x-forwarded-for'], req.ip);
  const extra = (process.env.HOME_IPS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const host = homeHost(req);
  const addrs = host ? await resolveHome(host) : [];
  return { home: isHomeIp(ip, [...addrs, ...extra]), ip };
}
