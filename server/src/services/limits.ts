import { createHash } from 'node:crypto';

// Entries expire in insertion order. Keep active counters when the map fills.
class WindowLimit {
  private entries = new Map<string, { count: number; expires: number }>();

  constructor(private limit: number, private duration: number, private capacity: number) {}

  take(key: string) {
    const now = Date.now();
    for (const [oldKey, entry] of this.entries) {
      if (entry.expires > now) break;
      this.entries.delete(oldKey);
    }
    let entry = this.entries.get(key);
    if (!entry) {
      if (this.entries.size >= this.capacity) return;
      entry = { count: 0, expires: now + this.duration };
      this.entries.set(key, entry);
    }
    if (entry.count >= this.limit) return;
    entry.count++;
    return () => {
      if (this.entries.get(key) !== entry) return;
      if (--entry.count === 0) this.entries.delete(key);
    };
  }
}

export function createLimits(maxKeys = 10_000) {
  const requests = new WindowLimit(120, 60_000, maxKeys);
  const accounts = new WindowLimit(5, 15 * 60_000, maxKeys);
  const addresses = new WindowLimit(15, 15 * 60_000, maxKeys);
  return {
    allowRequest: (ip: string) => Boolean(requests.take(ip)),
    reserveLogin(ip: string, email: string) {
      const accountKey = createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
      const releaseAccount = accounts.take(accountKey);
      if (!releaseAccount) return;
      const releaseAddress = addresses.take(ip);
      if (!releaseAddress) {
        releaseAccount();
        return;
      }
      return () => { releaseAccount(); releaseAddress(); };
    },
  };
}
