// Loads ByteSage's browser scripts into Node (they only need `window`), plus fixture builders.
const path = require('node:path');

globalThis.window = globalThis;
for (const f of ['core', 'detect', 'analyzers', 'export']) require(path.join(__dirname, '..', 'js', f + '.js'));

const BS = globalThis.BS;
const bytes = (x) => (typeof x === 'string' ? new TextEncoder().encode(x) : new Uint8Array(x));
const fakeFile = (name, data) => ({ name, size: data.length, type: '', lastModified: 0 });

/** A minimal JPEG whose EXIF holds camera make/model, a date, and (optionally) GPS. */
function jpegWithExif({ gps = true } = {}) {
  const parts = [];          // [offset, Uint8Array] pieces of the TIFF block
  const tiff = new Uint8Array(400);
  const dv = new DataView(tiff.buffer);
  tiff.set([0x49, 0x49]);    // "II" little-endian
  dv.setUint16(2, 42, true);
  dv.setUint32(4, 8, true);  // IFD0 at offset 8

  let dataOff = 200;         // strings/rationals go here
  const putAscii = (s) => { const o = dataOff; tiff.set(bytes(s + '\0'), o); dataOff += s.length + 1; return o; };
  const putRationals = (vals) => { const o = dataOff; vals.forEach(([n, d], i) => { dv.setUint32(o + i * 8, n, true); dv.setUint32(o + i * 8 + 4, d, true); }); dataOff += vals.length * 8; return o; };
  function writeIFD(at, entries) {
    dv.setUint16(at, entries.length, true);
    entries.forEach(([tag, type, count, value], i) => {
      const e = at + 2 + i * 12;
      dv.setUint16(e, tag, true); dv.setUint16(e + 2, type, true); dv.setUint32(e + 4, count, true);
      if (type === 2 && count <= 4) tiff.set(bytes(value), e + 8);
      else if (type === 3 && count === 1) dv.setUint16(e + 8, value, true);
      else dv.setUint32(e + 8, value, true);
    });
    dv.setUint32(at + 2 + entries.length * 12, 0, true);
  }

  const make = putAscii('Canon'), model = putAscii('EOS R6');
  const date = putAscii('2026:05:01 10:30:00');
  const ifd0 = [[0x010f, 2, 6, make], [0x0110, 2, 7, model], [0x0112, 3, 1, 6], [0x8769, 4, 1, 80]];
  if (gps) ifd0.push([0x8825, 4, 1, 130]);
  writeIFD(8, ifd0);
  const exposure = putRationals([[1, 250]]), fnum = putRationals([[18, 10]]);
  writeIFD(80, [[0x9003, 2, 20, date], [0x829a, 5, 1, exposure], [0x829d, 5, 1, fnum], [0x8827, 3, 1, 400]]);
  if (gps) {
    const lat = putRationals([[31, 1], [31, 1], [12, 1]]);   // 31°31'12" N
    const lon = putRationals([[74, 1], [21, 1], [36, 1]]);   // 74°21'36" E
    writeIFD(130, [[1, 2, 2, 'N\0'], [2, 5, 3, lat], [3, 2, 2, 'E\0'], [4, 5, 3, lon]]);
  }
  parts.push(tiff);

  const app1Len = 2 + 6 + tiff.length;
  return new Uint8Array([
    0xff, 0xd8,                                           // SOI
    0xff, 0xe1, app1Len >> 8, app1Len & 0xff,             // APP1
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00,                   // "Exif\0\0"
    ...tiff,
    0xff, 0xda, 0x00, 0x02,                               // SOS (stop)
    0xff, 0xd9,
  ]);
}

/** A real (stored, uncompressed) ZIP built by hand. */
function makeZip(files) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (d) => { let c = 0xffffffff; for (const b of d) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunks = [], central = [];
  let offset = 0;
  for (const { name, data = '' } of files) {
    const nb = bytes(name), db = bytes(data), crc = crc32(db);
    const local = new Uint8Array(30 + nb.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(8, 0, true);
    lv.setUint16(12, 0x5021, true); // 2020-01-01 ish date
    lv.setUint32(14, crc, true); lv.setUint32(18, db.length, true); lv.setUint32(22, db.length, true);
    lv.setUint16(26, nb.length, true); local.set(nb, 30);
    const cd = new Uint8Array(46 + nb.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x800, true); cv.setUint16(14, 0x5021, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, db.length, true); cv.setUint32(24, db.length, true);
    cv.setUint16(28, nb.length, true); cv.setUint32(42, offset, true); cd.set(nb, 46);
    chunks.push(local, db); central.push(cd);
    offset += local.length + db.length;
  }
  const cdSize = central.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
  const all = [...chunks, ...central, eocd];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.length; }
  return out;
}

module.exports = { BS, bytes, fakeFile, jpegWithExif, makeZip };
