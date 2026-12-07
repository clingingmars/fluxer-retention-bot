import fs from 'node:fs';
import path from 'node:path';
import {parseDuration} from './time.js';

const dataDir = process.env.DATA_DIR || './data';

function filePath() {
  return path.join(dataDir, 'channels.json');
}

function emptyDoc() {
  return {
    defaults: {
      retain: process.env.DEFAULT_RETAIN || '30d',
      skipPinned: true,
      enabled: true,
    },
    channels: {},
  };
}

export function loadConfig() {
  const p = filePath();
  if (!fs.existsSync(p)) return emptyDoc();
  try {
    const raw = JSON.parse(fs.readFileSync(p, 'utf8'));
    return {
      defaults: {
        ...emptyDoc().defaults,
        ...(raw.defaults || {}),
      },
      channels: raw.channels && typeof raw.channels === 'object' ? raw.channels : {},
    };
  } catch (err) {
    console.error('channels.json parse failed; using empty config (writes refused)', err);
    const doc = emptyDoc();
    // Marker so saveConfig will not overwrite the corrupt file with an empty doc.
    Object.defineProperty(doc, '__corruptLoad', {
      value: true,
      enumerable: false,
      writable: false,
      configurable: true,
    });
    return doc;
  }
}

export function saveConfig(doc) {
  if (doc?.__corruptLoad) {
    throw new Error(
      'Refusing to overwrite channels.json: file could not be parsed. Fix or restore it before changing policies.',
    );
  }
  fs.mkdirSync(dataDir, {recursive: true});
  const tmp = `${filePath()}.tmp`;
  const toWrite = {
    defaults: doc.defaults,
    channels: doc.channels,
  };
  fs.writeFileSync(tmp, JSON.stringify(toWrite, null, 2) + '\n');
  fs.renameSync(tmp, filePath());
}

export function listPolicies(doc = loadConfig()) {
  return Object.entries(doc.channels || {}).map(([channelId, policy]) =>
    normalizePolicy(channelId, policy, doc.defaults),
  );
}

export function getPolicy(channelId, doc = loadConfig()) {
  const raw = doc.channels?.[String(channelId)];
  if (!raw) return null;
  return normalizePolicy(channelId, raw, doc.defaults);
}

export function upsertPolicy(channelId, patch, doc = loadConfig()) {
  const id = String(channelId);
  const prev = doc.channels[id] || {};
  const next = {
    ...prev,
    ...patch,
  };
  if (next.retain != null) {
    const ms = parseDuration(next.retain);
    if (ms == null) throw new Error(`Invalid retain duration: ${next.retain} (use e.g. 7d, 12h, 90m)`);
  }
  doc.channels[id] = next;
  saveConfig(doc);
  return normalizePolicy(id, next, doc.defaults);
}

export function removePolicy(channelId, doc = loadConfig()) {
  const id = String(channelId);
  if (!doc.channels[id]) return false;
  delete doc.channels[id];
  saveConfig(doc);
  return true;
}

export function normalizePolicy(channelId, policy, defaults = {}) {
  const retain = policy.retain || defaults.retain || '30d';
  const retainMs = parseDuration(retain);
  if (retainMs == null) {
    throw new Error(`Invalid retain duration for #${channelId}: ${retain}`);
  }
  return {
    channelId: String(channelId),
    retain,
    retainMs,
    skipPinned: policy.skipPinned !== undefined ? Boolean(policy.skipPinned) : defaults.skipPinned !== false,
    enabled: policy.enabled !== undefined ? Boolean(policy.enabled) : defaults.enabled !== false,
    label: policy.label || null,
    updatedAt: policy.updatedAt || null,
    updatedBy: policy.updatedBy || null,
  };
}
