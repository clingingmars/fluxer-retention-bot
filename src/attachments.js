/**
 * Messages with these attachment types are kept whole (not deleted by retention).
 * Match is by filename extension and/or content-type (when present).
 */

const PROTECTED_EXTENSIONS = new Set([
  // documents
  'pdf',
  'doc',
  'docx',
  'odt',
  'rtf',
  'txt',
  // spreadsheets
  'xls',
  'xlsx',
  'csv',
  'ods',
  // presentations
  'ppt',
  'pptx',
  'odp',
  // archives
  'zip',
  '7z',
  'rar',
  'tar',
  'gz',
  'tgz',
]);

const PROTECTED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text',
  'application/rtf',
  'text/rtf',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'application/csv',
  'text/comma-separated-values',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.presentation',
  'application/zip',
  'application/x-zip-compressed',
  'application/x-7z-compressed',
  'application/vnd.rar',
  'application/x-rar-compressed',
  'application/x-tar',
  'application/gzip',
  'application/x-gzip',
]);

function keepProtectedAttachmentsEnabled() {
  return String(process.env.KEEP_PROTECTED_ATTACHMENTS || 'true').toLowerCase() !== 'false';
}

function normalizeMime(raw) {
  if (!raw || typeof raw !== 'string') return '';
  return raw.split(';')[0].trim().toLowerCase();
}

function extensionOf(filename) {
  if (!filename || typeof filename !== 'string') return '';
  const base = filename.split(/[/\\]/).pop() || '';
  const lower = base.toLowerCase();
  if (lower.endsWith('.tar.gz')) return 'gz';
  const dot = lower.lastIndexOf('.');
  if (dot < 0 || dot === lower.length - 1) return '';
  return lower.slice(dot + 1);
}

function attachmentList(msg) {
  const raw = msg?.attachments;
  if (!raw) return [];
  if (typeof raw.values === 'function') return [...raw.values()];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'object') return Object.values(raw);
  return [];
}

export function isProtectedAttachment(att) {
  const filename = att?.filename || att?.name || '';
  const ext = extensionOf(filename);
  if (ext && PROTECTED_EXTENSIONS.has(ext)) return true;

  const mime = normalizeMime(att?.contentType ?? att?.content_type ?? '');
  if (!mime) return false;
  if (PROTECTED_MIME_TYPES.has(mime)) return true;
  // text/plain alone is too broad; only keep when the filename says .txt
  if (mime === 'text/plain' && ext === 'txt') return true;
  return false;
}

/** True when the message has at least one protected attachment (keep whole message). */
export function messageHasProtectedAttachment(msg) {
  if (!keepProtectedAttachmentsEnabled()) return false;
  return attachmentList(msg).some(isProtectedAttachment);
}

export function protectedAttachmentSummary() {
  return [...PROTECTED_EXTENSIONS].sort().join(', ');
}
