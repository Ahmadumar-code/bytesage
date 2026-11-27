const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { BS, bytes, jpegWithExif, makeZip } = require('./helpers');

test('text statistics', () => {
  const t = BS.analyzeText('Hello world\n\nhello again, world!\n');
  assert.equal(t.lines, 3);
  assert.equal(t.blankLines, 1);
  assert.equal(t.words, 5);
  assert.equal(t.lineEndings, 'Unix / macOS (LF)');
  assert.deepEqual(t.topWords[0], ['hello', 2]);
  assert.equal(BS.analyzeText('a\r\nb').lineEndings, 'Windows (CRLF)');
});

test('encoding detection', () => {
  assert.equal(BS.decodeText(bytes('plain')).encoding, 'ASCII');
  assert.equal(BS.decodeText(bytes('café')).encoding, 'UTF-8');
  assert.equal(BS.decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x41])).encoding, 'UTF-8 (with BOM)');
  assert.equal(BS.decodeText(new Uint8Array([0x63, 0x61, 0x66, 0xe9])).text, 'café'); // Windows-1252
});

test('valid JSON statistics', () => {
  const j = BS.analyzeJSON('{"a":[1,2,{"b":null}],"c":"x"}');
  assert.equal(j.valid, true);
  assert.equal(j.depth, 4);
  assert.equal(j.totalKeys, 3);
  assert.equal(j.typeCounts.number, 2);
});

test('invalid JSON reports line and column', () => {
  const j = BS.analyzeJSON('{\n  "a": 1,\n  "b": }');
  assert.equal(j.valid, false);
  assert.equal(j.line, 3);
  assert.equal(j.column, 8);
  assert.ok(j.error.length < 200, 'error message is trimmed');
  assert.deepEqual([BS.analyzeJSON('[1, 2,, 3]').line, BS.analyzeJSON('[1, 2,, 3]').column], [1, 7]);
});

test('CSV: delimiter, quoting and column types', () => {
  const c = BS.analyzeCSV('name;age;joined\n"Smith; J";42;2024-01-05\nAli;31;2023-11-20\n"Say ""hi""";;2022-03-14\n', 'csv');
  assert.equal(c.delimiterName, 'semicolon');
  assert.equal(c.rows, 3);
  assert.equal(c.columns, 3);
  assert.equal(c.preview[0][0], 'Smith; J');
  assert.equal(c.preview[2][0], 'Say "hi"');
  const [name, age, joined] = c.columnStats;
  assert.equal(name.type, 'text');
  assert.equal(age.type, 'number');
  assert.equal(age.empty, 1);
  assert.equal(age.mean, 36.5);
  assert.equal(joined.type, 'date');
});

test('CSV: newlines inside quotes stay in one field', () => {
  const { rows } = BS.parseCSV('a,b\n"line1\nline2",x\n', ',');
  assert.equal(rows.length, 2);
  assert.equal(rows[1][0], 'line1\nline2');
});

test('byte entropy', () => {
  assert.equal(BS.analyzeBytes(new Uint8Array(100)).entropy, 0);
  const random = BS.analyzeBytes(crypto.randomBytes(65536));
  assert.ok(random.entropy > 7.9);
  assert.equal(random.label, 'Compressed or encrypted');
  assert.equal(BS.analyzeBytes(new Uint8Array(0)).label, 'Empty file');
});

test('SHA hashes match Node crypto', async () => {
  const data = bytes('ByteSage hashes everything');
  const h = await BS.hashAll(data.buffer);
  for (const [k, algo] of [['sha1', 'sha1'], ['sha256', 'sha256'], ['sha384', 'sha384'], ['sha512', 'sha512']]) {
    assert.equal(h[k], crypto.createHash(algo).update(data).digest('hex'));
  }
});

test('line diff', () => {
  const ops = BS.diffLines(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'd', 'e']);
  assert.equal(ops.map((o) => o.t + o.text).join(' '), '=a -b +x =c =d +e');
  assert.ok(BS.diffLines(['same'], ['same']).every((o) => o.t === '='));
});

test('EXIF: camera, settings and GPS', () => {
  const x = BS.parseExif(jpegWithExif());
  assert.equal(x.camera, 'Canon EOS R6');
  assert.equal(x.dateTaken, '2026:05:01 10:30:00');
  assert.equal(x.exposure, '1/250 s');
  assert.equal(x.aperture, 'f/1.8');
  assert.equal(x.iso, 400);
  assert.equal(x.orientation, 'Rotated 90° CW');
  assert.equal(x.gps.latitude, 31.52);
  assert.equal(x.gps.longitude, 74.36);
});

test('EXIF: no GPS, and non-JPEG input', () => {
  assert.equal(BS.parseExif(jpegWithExif({ gps: false })).gps, undefined);
  assert.equal(BS.parseExif(bytes('not a jpeg')), null);
  assert.equal(BS.parseExif(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2])), null);
});

test('ZIP listing and unsafe path warning', () => {
  const z = BS.listZip(makeZip([
    { name: 'docs/', data: '' },
    { name: 'docs/readme.txt', data: 'hello' },
    { name: '../../evil.sh', data: 'rm -rf' },
  ]));
  assert.equal(z.totalEntries, 3);
  assert.equal(z.files, 2);
  assert.equal(z.folders, 1);
  assert.equal(z.totalSize, 11);
  assert.equal(z.unsafePaths, 1);
  assert.equal(z.entries[1].name, 'docs/readme.txt');
  assert.equal(z.entries[1].method, 'Stored');
  assert.ok(BS.listZip(bytes('PK not really')).error);
});
