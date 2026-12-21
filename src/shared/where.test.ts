import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientIpOf, isHomeIp, isPrivateIp } from './where.ts';

test('private ranges count as home, CGNAT/Tailscale and public do not', () => {
  for (const ip of ['10.0.0.222', '192.168.1.5', '172.20.0.1', '127.0.0.1', '::1', '::ffff:10.0.0.5', 'fd7a:1234::1', 'fe80::1%en0']) {
    assert.equal(isPrivateIp(ip), true, ip);
  }
  for (const ip of ['100.101.102.103', '172.32.0.1', '8.8.8.8', '2a02:1748:dd5e:1::5', 'garbage', '']) {
    assert.equal(isPrivateIp(ip), false, ip);
  }
});

test('same public IPv4 as the DDNS name counts as home', () => {
  assert.equal(isHomeIp('84.115.20.7', ['84.115.20.7']), true);
  assert.equal(isHomeIp('84.115.20.8', ['84.115.20.7']), false);
  assert.equal(isHomeIp('84.115.20.7', []), false);
});

test('IPv6 from the same /64 as the home address counts as home', () => {
  assert.equal(isHomeIp('2a02:1748:dd5e:a10:1234:5678:9abc:def0', ['2a02:1748:dd5e:a10::22']), true);
  assert.equal(isHomeIp('2a02:1748:dd5e:a11::1', ['2a02:1748:dd5e:a10::22']), false);
});

test('client IP is the last X-Forwarded-For entry (set by Caddy), otherwise the socket', () => {
  assert.equal(clientIpOf('6.6.6.6, 84.115.20.7', '127.0.0.1'), '84.115.20.7');
  assert.equal(clientIpOf(undefined, '172.18.0.1'), '172.18.0.1');
});
