import {buildRetainPolicyPatch} from './src/policy-patch.js';

let failed = 0;

function check(label, got, expected) {
  const g = JSON.stringify(got);
  const e = JSON.stringify(expected);
  if (g !== e) {
    console.error(`fail ${label}\n  got ${g}\n  expected ${e}`);
    failed += 1;
  } else {
    console.log(`ok ${label}`);
  }
}

check(
  'new policy seeds defaults',
  buildRetainPolicyPatch({
    existing: null,
    retain: '7d',
    label: 'chat',
    updatedAt: 1,
    updatedBy: 'u1',
  }),
  {
    retain: '7d',
    label: 'chat',
    updatedAt: 1,
    updatedBy: 'u1',
    enabled: true,
    skipPinned: true,
  },
);

check(
  'set on existing preserves pins/disable',
  buildRetainPolicyPatch({
    existing: {channelId: '1', retain: '30d', skipPinned: false, enabled: false},
    retain: '12h',
    label: 'chat',
    updatedAt: 2,
    updatedBy: 'u2',
  }),
  {
    retain: '12h',
    label: 'chat',
    updatedAt: 2,
    updatedBy: 'u2',
  },
);

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
