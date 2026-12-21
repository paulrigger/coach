// Bin ich zuhause? Eine Web-App kann den WLAN-Namen nicht lesen. Stattdessen vergleicht der Server die Absender-IP:
// Im Heim-WLAN kommt die Anfrage entweder aus einem privaten Netz (Hairpin-NAT, direkter Zugriff)
// oder von derselben öffentlichen IP, auf die die DDNS-Adresse zeigt. Rein, getestet.

/** IPv4 als Zahl, sonst null. Akzeptiert auch IPv4-mapped IPv6 (::ffff:10.0.0.5). */
function v4(ip: string): number | null {
  const s = ip.startsWith('::ffff:') ? ip.slice(7) : ip;
  const p = s.split('.');
  if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || Number(x) > 255)) return null;
  return p.reduce((a, x) => a * 256 + Number(x), 0);
}

const inV4 = (n: number, base: string, bits: number) => {
  const b = v4(base)!;
  const size = 2 ** (32 - bits);
  return Math.floor(n / size) === Math.floor(b / size);
};

/** IPv6 auf 8 Gruppen à 16 bit ausgeschrieben, sonst null. */
function v6Groups(ip: string): number[] | null {
  const s = ip.split('%')[0].toLowerCase();
  if (!s.includes(':') || v4(s) !== null) return null;
  const [head, tail] = s.split('::');
  if (s.split('::').length > 2) return null;
  const parse = (part: string | undefined) => (part ? part.split(':').map((g) => parseInt(g, 16)) : []);
  const h = parse(head);
  const t = parse(tail);
  if ([...h, ...t].some((g) => Number.isNaN(g) || g < 0 || g > 0xffff)) return null;
  const fill = tail === undefined ? 0 : 8 - h.length - t.length;
  const all = [...h, ...Array(Math.max(0, fill)).fill(0), ...t];
  return all.length === 8 ? all : null;
}

/** Privates Netz (RFC 1918, Loopback, Link-local, IPv6 ULA/Link-local). CGNAT/Tailscale (100.64/10) zählt nicht. */
export function isPrivateIp(ip: string): boolean {
  const n = v4(ip);
  if (n !== null) {
    return inV4(n, '10.0.0.0', 8) || inV4(n, '172.16.0.0', 12) || inV4(n, '192.168.0.0', 16)
      || inV4(n, '127.0.0.0', 8) || inV4(n, '169.254.0.0', 16);
  }
  const g = v6Groups(ip);
  if (!g) return false;
  if (g.every((x, i) => (i < 7 ? x === 0 : x === 1))) return true; // ::1
  return (g[0] & 0xfe00) === 0xfc00 || (g[0] & 0xffc0) === 0xfe80; // fc00::/7, fe80::/10
}

/** Zuhause = privates Netz oder gleiche öffentliche Adresse wie das Heimnetz (IPv4 exakt, IPv6 gleiches /64). */
export function isHomeIp(ip: string, homeAddrs: string[]): boolean {
  if (!ip) return false;
  if (isPrivateIp(ip)) return true;
  const n = v4(ip);
  if (n !== null) return homeAddrs.some((h) => v4(h) === n);
  const g = v6Groups(ip);
  if (!g) return false;
  return homeAddrs.some((h) => {
    const hg = v6Groups(h);
    return !!hg && hg.slice(0, 4).every((x, i) => x === g[i]);
  });
}

/** Absender-IP: letzter Eintrag in X-Forwarded-For (den setzt Caddy, davor kann der Client etwas fälschen). */
export function clientIpOf(xff: string | string[] | undefined, socketIp: string): string {
  const raw = Array.isArray(xff) ? xff.join(',') : xff;
  if (!raw) return socketIp;
  const list = raw.split(',').map((s) => s.trim()).filter(Boolean);
  return list[list.length - 1] ?? socketIp;
}
