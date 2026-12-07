import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'retention-config-'));
process.env.DATA_DIR = dir;

const {loadConfig, saveConfig, upsertPolicy} = await import('./src/config.js');

let failed = 0;
function ok(label) {
  console.log(`ok ${label}`);
}
function fail(label, err) {
  console.error(`fail ${label}`, err?.message || err);
  failed += 1;
}

const good = {
  defaults: {retain: '30d', skipPinned: true, enabled: true},
  channels: {
    '111': {retain: '7d', skipPinned: false, enabled: false},
  },
};
fs.writeFileSync(path.join(dir, 'channels.json'), JSON.stringify(good, null, 2) + '\n');

const loaded = loadConfig();
if (loaded.channels['111']?.retain !== '7d') {
  fail('load good config', loaded);
} else {
  ok('load good config');
}

fs.writeFileSync(path.join(dir, 'channels.json'), '{not-json');
const corrupt = loadConfig();
if (!corrupt.__corruptLoad) {
  fail('corrupt load marker missing');
} else {
  ok('corrupt load marker');
}

try {
  saveConfig(corrupt);
  fail('save should refuse corrupt load');
} catch (err) {
  if (/Refusing to overwrite/.test(err.message)) ok('save refuses corrupt load');
  else fail('unexpected save error', err);
}

try {
  upsertPolicy('222', {retain: '1d'});
  fail('upsert should refuse when file corrupt');
} catch (err) {
  if (/Refusing to overwrite/.test(err.message)) ok('upsert refuses when file corrupt');
  else fail('unexpected upsert error', err);
}

const stillCorrupt = fs.readFileSync(path.join(dir, 'channels.json'), 'utf8');
if (stillCorrupt === '{not-json') ok('corrupt file left intact');
else fail('corrupt file was overwritten', stillCorrupt);

// cleanup module cache not needed; remove tmp
try {
  fs.rmSync(dir, {recursive: true, force: true});
} catch {}

if (failed) {
  console.error(`${failed} failed`);
  process.exit(1);
}
