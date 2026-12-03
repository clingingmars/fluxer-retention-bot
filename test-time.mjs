import {parseDuration, formatDuration} from './src/time.js';

const cases = [
  ['30d', 30 * 86400000],
  ['7d', 7 * 86400000],
  ['12h', 12 * 3600000],
  ['90m', 90 * 60000],
  ['2w', 14 * 86400000],
];

let failed = 0;
for (const [raw, expect] of cases) {
  const got = parseDuration(raw);
  if (got !== expect) {
    console.error('FAIL', raw, got, expect);
    failed++;
  } else {
    console.log('ok', raw, '→', formatDuration(got));
  }
}
if (parseDuration('nope') !== null) {
  console.error('FAIL expected null');
  failed++;
}
process.exit(failed ? 1 : 0);
