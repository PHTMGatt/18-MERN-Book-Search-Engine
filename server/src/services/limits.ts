import { createHash } from 'node:crypto';
import { isIP, isIPv6 } from 'node:net';
import type { Request } from 'express';

// Entries expire in insertion order. When the map fills, the oldest counter goes, so strangers
// who fill it cannot keep a new visitor out.
class WindowLimit {
  private entries = new Map<string, { count: number; limit: number; expires: number }>();

  constructor(private limit: number, private duration: number, private capacity: number) {}

  // A new key keeps the limit it starts with until its window ends.
  take(key: string, limit = this.limit) {
    const now = Date.now();
    for (const [oldKey, entry] of this.entries) {
      if (entry.expires > now) break;
      this.entries.delete(oldKey);
    }
    let entry = this.entries.get(key);
    if (!entry) {
      if (this.entries.size >= this.capacity) this.entries.delete(this.entries.keys().next().value!);
      entry = { count: 0, limit, expires: now + this.duration };
      this.entries.set(key, entry);
    }
    if (entry.count >= entry.limit) return;
    entry.count++;
    return () => {
      if (this.entries.get(key) !== entry) return;
      if (--entry.count === 0) this.entries.delete(key);
    };
  }
}

// Render puts Cloudflare and its own proxy in front of the app, so req.ip can be an address many visitors share.
// Cloudflare names the visitor in CF-Connecting-IP and refuses a public request that brings its own.
// Anywhere else anyone could send that header, so it is ignored.
export function visitorAddress(req: Request) {
  const visitor = req.headers['cf-connecting-ip'];
  if (process.env.RENDER === 'true' && typeof visitor === 'string' && isIP(visitor)) return visitor;
  return req.ip ?? 'unknown';
}

// One IPv6 customer normally holds a whole /64, so count that network as one address.
// IPv4 stays exact, including when it arrives written as IPv6 (::ffff:192.0.2.1).
function clientKey(ip: string) {
  if (!isIPv6(ip)) return ip;
  const hex = ip.split('%')[0].replace(/(\d+)\.(\d+)\.(\d+)\.(\d+)$/, (_, a, b, c, d) =>
    `${(a * 256 + Number(b)).toString(16)}:${(c * 256 + Number(d)).toString(16)}`);
  const [head, tail] = hex.split('::').map(part => part.split(':').filter(Boolean).map(group => parseInt(group, 16)));
  const groups = tail ? [...head, ...Array(8 - head.length - tail.length).fill(0), ...tail] : head;
  if (groups.slice(0, 5).every(group => group === 0) && groups[5] === 0xffff) {
    return [groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join('.');
  }
  return groups.slice(0, 4).map(group => group.toString(16)).join(':') + '::/64';
}

const quarterHour = 15 * 60_000;

export function createLimits(maxKeys = 10_000) {
  const requests = new WindowLimit(120, 60_000, maxKeys);
  const signups = new WindowLimit(10, quarterHour, maxKeys);
  const addresses = new WindowLimit(15, quarterHour, maxKeys);
  const accounts = new WindowLimit(20, quarterHour, maxKeys);
  const accountsByAddress = new WindowLimit(5, quarterHour, maxKeys);
  return {
    allowRequest: (ip: string) => Boolean(requests.take(clientKey(ip))),
    reserveSignup: (ip: string) => signups.take(clientKey(ip)),
    // A full account never refuses a login by itself, or a stranger could lock the reader out.
    // It only cuts the tries for each address that starts failing from then on, which makes
    // guessing from many addresses slower and still lets the reader in with the right password.
    reserveLogin(ip: string, email: string) {
      const address = clientKey(ip);
      const account = createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
      const releaseAddress = addresses.take(address);
      if (!releaseAddress) return;
      const releaseAccount = accounts.take(account);
      const releasePair = accountsByAddress.take(`${account} ${address}`, releaseAccount ? 5 : 2);
      if (!releasePair) {
        releaseAccount?.();
        releaseAddress();
        return;
      }
      return () => { releasePair(); releaseAccount?.(); releaseAddress(); };
    },
  };
}
