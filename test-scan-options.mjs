import {resolveEffectiveDryRun} from './src/scan-options.js';

const cases = [
  [{globalDryRun: true, dryRun: false, forceLive: false}, true],
  [{globalDryRun: true, dryRun: false, forceLive: true}, false],
  [{globalDryRun: true, dryRun: true, forceLive: true}, false],
  [{globalDryRun: false, dryRun: true, forceLive: false}, true],
  [{globalDryRun: false, dryRun: false, forceLive: false}, false],
  [{globalDryRun: false, dryRun: false, forceLive: true}, false],
];

let failed = 0;
for (const [input, expected] of cases) {
  const got = resolveEffectiveDryRun(input);
  const label = JSON.stringify(input);
  if (got !== expected) {
    console.error(`fail ${label} → ${got} (expected ${expected})`);
    failed += 1;
  } else {
    console.log(`ok ${label} → ${got}`);
  }
}

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
