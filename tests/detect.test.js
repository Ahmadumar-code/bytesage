const test = require('node:test');
const assert = require('node:assert/strict');
const { BS, bytes, fakeFile, jpegWithExif, makeZip } = require('./helpers');

const detect = (name, data) => BS.detect(data, fakeFile(name, data));
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

test('detects PNG by magic bytes', () => {
  const d = detect('pic.png', PNG);
  assert.equal(d.name, 'PNG image');
  assert.equal(d.category, 'image');
  assert.equal(d.mismatch, false);
});

test('flags a PNG disguised as a PDF', () => {
  const d = detect('report.pdf', PNG);
  assert.equal(d.name, 'PNG image');
  assert.equal(d.mismatch, true);
  assert.match(d.mismatchReason, /\.pdf/);
});

test('detects JPEG and PDF', () => {
  assert.equal(detect('a.jpg', jpegWithExif()).name, 'JPEG image');
  assert.equal(detect('a.pdf', bytes('%PDF-1.7\n')).name, 'PDF document');
});

test('identifies Office files inside ZIP containers', () => {
  const docx = makeZip([{ name: '[Content_Types].xml', data: '<x/>' }, { name: 'word/document.xml', data: '<w/>' }]);
  const d = detect('letter.docx', docx);
  assert.equal(d.name, 'Word document (DOCX)');
  assert.equal(d.container, 'zip');
  assert.equal(d.mismatch, false);

  const zip = makeZip([{ name: 'readme.txt', data: 'hi' }]);
  assert.equal(detect('stuff.zip', zip).name, 'ZIP archive');
});

test('text detection by extension and content', () => {
  assert.equal(detect('data.json', bytes('{"a":1}')).subtype, 'json');
  assert.equal(detect('noext', bytes('[1,2,3]')).subtype, 'json');
  assert.equal(detect('people.csv', bytes('a,b\n1,2\n')).subtype, 'csv');
  assert.equal(detect('script.py', bytes('print("hi")\n')).name, 'Python source');
  assert.equal(detect('logo', bytes('<svg xmlns="x"></svg>')).category, 'image');
});

test('text with a binary extension is a mismatch', () => {
  const d = detect('photo.png', bytes('just some text\n'));
  assert.equal(d.isText, true);
  assert.equal(d.mismatch, true);
});

test('weak signatures do not misfire on text', () => {
  // "MZ" starts Windows executables, but this is plain text
  assert.equal(detect('notes.txt', bytes('MZ was here, writing notes.\n')).name, 'Plain text');
});

test('empty files are text in the "empty" category', () => {
  const d = detect('empty.txt', new Uint8Array(0));
  assert.equal(d.category, 'empty');
});
