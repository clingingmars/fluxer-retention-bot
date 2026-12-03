/** Parse retention durations like 30d, 12h, 90m, 2w. */

const UNIT_MS = {
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 7 * 86_400_000,
};

/**
 * @param {string} raw
 * @returns {number|null} milliseconds
 */
export function parseDuration(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return null;
  const m = s.match(/^(\d+(?:\.\d+)?)\s*([smhdw])$/i);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return null;
  const unit = m[2].toLowerCase();
  const ms = UNIT_MS[unit];
  if (!ms) return null;
  return Math.round(n * ms);
}

export function formatDuration(ms) {
  if (!ms || ms < 0) return '0s';
  const units = [
    ['w', UNIT_MS.w],
    ['d', UNIT_MS.d],
    ['h', UNIT_MS.h],
    ['m', UNIT_MS.m],
    ['s', UNIT_MS.s],
  ];
  for (const [label, size] of units) {
    if (ms >= size && ms % size === 0) return `${ms / size}${label}`;
  }
  if (ms >= UNIT_MS.d) return `${(ms / UNIT_MS.d).toFixed(1)}d`;
  if (ms >= UNIT_MS.h) return `${(ms / UNIT_MS.h).toFixed(1)}h`;
  if (ms >= UNIT_MS.m) return `${Math.round(ms / UNIT_MS.m)}m`;
  return `${Math.round(ms / 1000)}s`;
}

export function formatWhen(ts) {
  const d = new Date(ts);
  return d.toLocaleString('en-US', {
    timeZone: process.env.TZ || 'America/New_York',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}
