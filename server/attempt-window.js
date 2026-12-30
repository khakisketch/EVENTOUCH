'use strict';

const WINDOW_MS = 10 * 60_000;

// Counts attempts as they start, so a burst cannot slip past before any of them finishes.
function createAttemptWindow(limit, now = () => Date.now()) {
  const entries = new Map();
  const live = (key) => {
    const entry = entries.get(key);
    if (entry && now() - entry.since < WINDOW_MS) return entry;
    entries.delete(key);
    return null;
  };
  return {
    full: (key) => (live(key)?.count || 0) >= limit,
    add(key) {
      if (entries.size > 5000) for (const [name] of entries) live(name);
      const entry = live(key) || { since: now(), count: 0 };
      entry.count += 1;
      entries.set(key, entry);
    },
    refund(key) {
      const entry = live(key);
      if (entry && entry.count > 0) entry.count -= 1;
    },
  };
}

module.exports = { createAttemptWindow };
