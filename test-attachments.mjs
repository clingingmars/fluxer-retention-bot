import {
  isProtectedAttachment,
  messageHasProtectedAttachment,
} from './src/attachments.js';

const cases = [
  [{filename: 'notes.pdf', contentType: 'application/pdf'}, true],
  [{filename: 'report.DOCX', contentType: null}, true],
  [{filename: 'sheet.xlsx', contentType: 'application/octet-stream'}, true],
  [{filename: 'deck.pptx'}, true],
  [{filename: 'bundle.tar.gz'}, true],
  [{filename: 'archive.7z'}, true],
  [{filename: 'photo.png', contentType: 'image/png'}, false],
  [{filename: 'clip.mp4', contentType: 'video/mp4'}, false],
  [{filename: 'readme', contentType: 'text/plain'}, false],
  [{filename: 'readme.txt', contentType: 'text/plain'}, true],
  [{filename: 'mystery.bin', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}, true],
];

let failed = 0;
for (const [att, expect] of cases) {
  const got = isProtectedAttachment(att);
  if (got !== expect) {
    console.error('FAIL attachment', att, 'got', got, 'want', expect);
    failed += 1;
  } else {
    console.log('ok', att.filename, '→', got);
  }
}

const keepMsg = {
  attachments: new Map([
    ['1', {filename: 'a.png', contentType: 'image/png'}],
    ['2', {filename: 'b.zip', contentType: 'application/zip'}],
  ]),
};
const dropMsg = {
  attachments: [{filename: 'cat.jpg', contentType: 'image/jpeg'}],
};
if (!messageHasProtectedAttachment(keepMsg)) {
  console.error('FAIL expected keep whole message with zip');
  failed += 1;
} else {
  console.log('ok message with zip kept');
}
if (messageHasProtectedAttachment(dropMsg)) {
  console.error('FAIL expected image-only message not protected');
  failed += 1;
} else {
  console.log('ok image-only not protected');
}

process.exit(failed ? 1 : 0);
