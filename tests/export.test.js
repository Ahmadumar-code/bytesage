const test = require('node:test');
const assert = require('node:assert/strict');
const { BS, bytes, fakeFile } = require('./helpers');

async function entryFor(name, text) {
  const data = bytes(text);
  const file = fakeFile(name, data);
  const e = { file, path: name, dups: [] };
  e.hashes = await BS.hashAll(data.buffer);
  e.detected = BS.detect(data, file);
  e.bytes = BS.analyzeBytes(data);
  const { text: t, encoding } = BS.decodeText(data);
  e.encoding = encoding;
  e.textStats = BS.analyzeText(t);
  if (e.detected.subtype === 'json') e.json = BS.analyzeJSON(t);
  return e;
}

test('JSON report omits the parsed value but keeps stats', async () => {
  const r = BS.buildReport(await entryFor('cfg.json', '{"a":{"b":[1,2]}}'));
  assert.equal(r.generator, 'ByteSage');
  assert.equal(r.detection.type, 'JSON data');
  assert.equal(r.json.valid, true);
  assert.equal(r.json.value, undefined);
  assert.equal(r.hashes.sha256.length, 64);
  assert.doesNotThrow(() => JSON.stringify(r));
});

test('Markdown report has the main sections and escapes pipes', async () => {
  const md = BS.toMarkdown(BS.buildReport(await entryFor('a|b.txt', 'hello world\n')));
  for (const h of ['# ByteSage report', '## File', '## Hashes', '## Byte analysis', '## Text']) assert.ok(md.includes(h), h);
  assert.ok(md.includes('a\\|b.txt'));
});

test('summary is short and mentions the hash', async () => {
  const s = BS.toSummary(BS.buildReport(await entryFor('n.txt', 'hi\n')));
  assert.ok(s.split('\n').length <= 8);
  assert.match(s, /SHA-256: [0-9a-f]{64}/);
});
