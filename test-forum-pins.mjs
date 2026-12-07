import {isPinnedForumThread} from './src/purge.js';

const CHANNEL_FLAG_PINNED = 1 << 1;

const cases = [
  [{flags: CHANNEL_FLAG_PINNED}, true],
  [{flags: CHANNEL_FLAG_PINNED | (1 << 4)}, true],
  [{pinned: true, flags: 0}, true],
  [{flags: 0}, false],
  [{flags: 1 << 4}, false],
  [{}, false],
  [null, false],
  [undefined, false],
];

let failed = 0;
for (const [thread, expected] of cases) {
  const got = isPinnedForumThread(thread);
  const label = thread == null ? String(thread) : JSON.stringify(thread);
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
