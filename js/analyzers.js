/* ByteSage — analyzers: text, JSON, CSV, image, raw bytes, and line diff. Pure functions, no DOM output. */
(function () {
  'use strict';
  const BS = window.BS;

  const STOPWORDS = new Set((
    'the and for are but not you all any can had her was one our out has have from they this that with ' +
    'what when where which who will would there their them then than been were said each she his him how ' +
    'its into more some such only other also just like over very your about after before could should ' +
    'these those because while being does did doing here why own same both few most off once again too ' +
    'let var const function return true false null none self def import else elif class new end'
  ).split(/\s+/));

  /* ---------------------------------------------------------------- text */
  BS.analyzeText = function (text) {
    const n = text.length;
    let lines = 0, blank = 0, crlf = 0, lf = 0, cr = 0, nonWs = 0;
    let cur = 0, curHasContent = false, totalLen = 0, longest = 0, longestAt = 0;

    function endLine(final) {
      if (final && cur === 0 && !curHasContent) return; // nothing after the last newline
      lines++;
      totalLen += cur;
      if (!curHasContent) blank++;
      if (cur > longest) { longest = cur; longestAt = lines; }
      cur = 0;
      curHasContent = false;
    }

    for (let i = 0; i < n; i++) {
      const c = text.charCodeAt(i);
      if (c === 13 || c === 10) {
        if (c === 13 && text.charCodeAt(i + 1) === 10) { crlf++; i++; }
        else if (c === 13) cr++;
        else lf++;
        endLine(false);
      } else {
        cur++;
        if (c !== 32 && c !== 9) { curHasContent = true; nonWs++; }
      }
    }
    endLine(true);

    const freq = new Map();
    let words = 0;
    const re = /[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu;
    let m;
    while ((m = re.exec(text)) !== null) {
      words++;
      const w = m[0].toLowerCase();
      freq.set(w, (freq.get(w) || 0) + 1);
    }
    const topWords = [...freq.entries()]
      .filter(([w]) => w.length >= 3 && !STOPWORDS.has(w) && !/^\d+$/.test(w))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);

    let endings = 'None (single line)';
    const kinds = [crlf && 'CRLF', lf && 'LF', cr && 'CR'].filter(Boolean);
    if (kinds.length > 1) endings = 'Mixed (' + kinds.join(' + ') + ')';
    else if (crlf) endings = 'Windows (CRLF)';
    else if (lf) endings = 'Unix / macOS (LF)';
    else if (cr) endings = 'Classic Mac (CR)';

    return {
      characters: n,
      nonWhitespace: nonWs,
      words,
      uniqueWords: freq.size,
      lines,
      blankLines: blank,
      avgLineLength: lines ? +(totalLen / lines).toFixed(1) : 0,
      longestLine: { length: longest, line: longestAt },
      lineEndings: endings,
      readingMinutes: words ? Math.max(1, Math.round(words / 200)) : 0,
      topWords,
    };
  };

  /* ---------------------------------------------------------------- JSON */
  const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
  BS.typeOf = typeOf;

  /** Find the character index where JSON stops being valid (browsers don't always say). */
  function locateJSONError(s) {
    let i = 0;
    const n = s.length;
    const ws = () => { while (i < n && (s[i] === ' ' || s[i] === '\t' || s[i] === '\n' || s[i] === '\r')) i++; };
    const fail = () => { throw i; };
    function str() {
      i++;
      while (i < n) {
        const c = s[i];
        if (c === '"') { i++; return; }
        if (c === '\\') { i += 2; continue; }
        if (c < ' ') fail();
        i++;
      }
      fail();
    }
    function value() {
      ws();
      const c = s[i];
      if (c === '{') {
        i++; ws();
        if (s[i] === '}') { i++; return; }
        for (;;) {
          ws();
          if (s[i] !== '"') fail();
          str(); ws();
          if (s[i] !== ':') fail();
          i++; value(); ws();
          if (s[i] === ',') { i++; continue; }
          if (s[i] === '}') { i++; return; }
          fail();
        }
      }
      if (c === '[') {
        i++; ws();
        if (s[i] === ']') { i++; return; }
        for (;;) {
          value(); ws();
          if (s[i] === ',') { i++; continue; }
          if (s[i] === ']') { i++; return; }
          fail();
        }
      }
      if (c === '"') return str();
      if (c === '-' || (c >= '0' && c <= '9')) {
        const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(s.slice(i, i + 400));
        if (!m) fail();
        i += m[0].length;
        return;
      }
      for (const lit of ['true', 'false', 'null']) if (s.startsWith(lit, i)) { i += lit.length; return; }
      fail();
    }
    try {
      value(); ws();
      if (i < n) fail();
      return null;
    } catch (pos) {
      return typeof pos === 'number' ? pos : null; // non-number = stack overflow on very deep input
    }
  }

  BS.analyzeJSON = function (text) {
    let value;
    try {
      value = JSON.parse(text);
    } catch (err) {
      // Chrome repeats the whole input in its message ("…, "<text>" is not valid JSON"); drop that part.
      let msg = String(err.message || err).replace(/,\s*"[\s\S]*" is not valid JSON\s*$/, '');
      if (msg.length > 200) msg = msg.slice(0, 200) + '…';
      let line = null, column = null, m, pos = null;
      if ((m = /line (\d+) column (\d+)/i.exec(msg))) {
        line = +m[1]; column = +m[2];
      } else if ((m = /position (\d+)/i.exec(msg))) {
        pos = +m[1];
      } else {
        pos = locateJSONError(text);
      }
      if (pos != null) {
        const before = text.slice(0, pos);
        line = before.split('\n').length;
        column = pos - before.lastIndexOf('\n');
      }
      let context = null;
      if (line != null) {
        const src = text.split(/\r?\n/)[line - 1] || '';
        const start = Math.max(0, column - 60);
        context = { text: src.slice(start, start + 120), caret: column - 1 - start };
      }
      return { valid: false, error: msg, line, column, context };
    }

    const counts = { object: 0, array: 0, string: 0, number: 0, boolean: 0, null: 0 };
    const uniqueKeys = new Set();
    let maxDepth = 0, keys = 0;
    const stack = [[value, 1]];
    while (stack.length) {
      const [v, d] = stack.pop();
      const t = typeOf(v);
      counts[t]++;
      if (d > maxDepth) maxDepth = d;
      if (t === 'array') for (const x of v) stack.push([x, d + 1]);
      else if (t === 'object') for (const k in v) { keys++; uniqueKeys.add(k); stack.push([v[k], d + 1]); }
    }
    const rootType = typeOf(value);
    return {
      valid: true,
      rootType,
      rootSize: rootType === 'array' ? value.length : rootType === 'object' ? Object.keys(value).length : null,
      depth: maxDepth,
      totalKeys: keys,
      uniqueKeys: uniqueKeys.size,
      typeCounts: counts,
      value,
    };
  };

  /* ---------------------------------------------------------------- CSV */
  const DELIMS = { ',': 'comma', ';': 'semicolon', '\t': 'tab', '|': 'pipe' };

  function countOutsideQuotes(line, d) {
    let q = false, count = 0;
    for (const ch of line) {
      if (ch === '"') q = !q;
      else if (ch === d && !q) count++;
    }
    return count;
  }

  BS.detectDelimiter = function (text, ext) {
    if (ext === 'tsv') return '\t';
    const sample = text.slice(0, 20000).split(/\r\n|\n|\r/).filter((l) => l.trim()).slice(0, 20);
    let best = ',', bestScore = -1;
    for (const d of Object.keys(DELIMS)) {
      const counts = sample.map((l) => countOutsideQuotes(l, d));
      const first = counts[0] || 0;
      if (!first) continue;
      const consistency = counts.filter((c) => c === first).length / counts.length;
      const score = consistency * 100 + Math.min(first, 50);
      if (score > bestScore) { bestScore = score; best = d; }
    }
    return best;
  };

  /** RFC-4180-style parser: handles quoted fields, escaped quotes and newlines inside quotes. */
  BS.parseCSV = function (text, d, maxRows = Infinity) {
    const rows = [];
    let row = [], field = '', q = false, i = 0, start = 0;
    const n = text.length;
    while (i < n) {
      const c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
          q = false; i++; continue;
        }
        // copy a run of ordinary characters in one go (much faster than char-by-char)
        start = i;
        while (i < n && text[i] !== '"') i++;
        field += text.slice(start, i);
        continue;
      }
      if (c === '"' && field === '') { q = true; i++; continue; }
      if (c === d) { row.push(field); field = ''; i++; continue; }
      if (c === '\r' || c === '\n') {
        row.push(field); field = '';
        rows.push(row); row = [];
        if (c === '\r' && text[i + 1] === '\n') i++;
        i++;
        if (rows.length >= maxRows) return { rows, truncated: i < n };
        continue;
      }
      start = i;
      while (i < n && text[i] !== d && text[i] !== '\r' && text[i] !== '\n' && text[i] !== '"') i++;
      if (i === start) { field += c; i++; } else field += text.slice(start, i);
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return { rows, truncated: false };
  };

  const NUM_RE = /^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;
  const BOOL_RE = /^(true|false|yes|no)$/i;
  const DATE_RE = /^(\d{4}-\d{1,2}-\d{1,2}([ T]\d{1,2}:\d{2}(:\d{2})?)?|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})/;

  BS.analyzeCSV = function (text, ext) {
    const delimiter = BS.detectDelimiter(text, ext);
    const MAX_ROWS = 200000;
    const parsed = BS.parseCSV(text, delimiter, MAX_ROWS + 1);
    const rows = parsed.rows.filter((r) => !(r.length === 1 && r[0].trim() === ''));
    const base = { delimiter, delimiterName: DELIMS[delimiter], truncated: parsed.truncated };
    if (!rows.length) return { ...base, rows: 0, columns: 0, header: [], columnStats: [], preview: [], inconsistentRows: 0 };

    const headerRow = rows[0];
    const data = rows.slice(1);
    let ncol = headerRow.length, inconsistent = 0;
    for (const r of data) {
      if (r.length > ncol) ncol = r.length;
      if (r.length !== headerRow.length) inconsistent++;
    }
    const header = [];
    for (let c = 0; c < ncol; c++) header.push((headerRow[c] || '').trim() || `Column ${c + 1}`);

    const columnStats = header.map((name, c) => {
      let empty = 0, filled = 0, numCount = 0, boolCount = 0, dateCount = 0;
      let min = Infinity, max = -Infinity, sum = 0, uniqueCapped = false;
      const uniq = new Set();
      for (const r of data) {
        const v = (r[c] == null ? '' : r[c]).trim();
        if (!v) { empty++; continue; }
        filled++;
        if (uniq.size < 10000) uniq.add(v); else if (!uniq.has(v)) uniqueCapped = true;
        if (NUM_RE.test(v)) {
          const x = Number(v);
          numCount++; sum += x;
          if (x < min) min = x;
          if (x > max) max = x;
        } else if (BOOL_RE.test(v)) boolCount++;
        else if (DATE_RE.test(v)) dateCount++;
      }
      let type = 'text';
      if (!filled) type = 'empty';
      else if (numCount / filled >= 0.9) type = 'number';
      else if (boolCount / filled >= 0.9) type = 'boolean';
      else if (dateCount / filled >= 0.9) type = 'date';
      const stat = { name, type, filled, empty, unique: uniq.size, uniqueCapped };
      if (type === 'number' && numCount) Object.assign(stat, { min, max, mean: sum / numCount, sum });
      return stat;
    });

    return {
      ...base,
      rows: data.length,
      columns: ncol,
      header,
      columnStats,
      inconsistentRows: inconsistent,
      preview: data.slice(0, 20),
    };
  };

  /* ---------------------------------------------------------------- image */
  function gcd(a, b) { return b ? gcd(b, a % b) : a; }
  function aspectRatio(w, h) {
    if (!w || !h) return '—';
    const g = gcd(w, h);
    const a = w / g, b = h / g;
    return a <= 50 && b <= 50 ? `${a}:${b}` : `${(w / h).toFixed(2)}:1`;
  }
  const toHexColor = (r, g, b) => '#' + [r, g, b].map((x) => Math.round(x).toString(16).padStart(2, '0')).join('');

  function loadImg(url) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Your browser cannot decode this image format.'));
      img.src = url;
    });
  }

  function samplePalette(source, w, h) {
    const scale = w && h ? Math.min(1, 120 / Math.max(w, h)) : 1;
    const cw = Math.max(1, Math.round((w || 120) * scale));
    const ch = Math.max(1, Math.round((h || 120) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, 0, 0, cw, ch);
    const d = ctx.getImageData(0, 0, cw, ch).data; // throws if the canvas is tainted

    let sr = 0, sg = 0, sb = 0, opaque = 0, hasAlpha = false;
    const buckets = new Map();
    for (let i = 0; i < d.length; i += 4) {
      const a = d[i + 3];
      if (a < 255) hasAlpha = true;
      if (a < 16) continue;
      const r = d[i], g = d[i + 1], b = d[i + 2];
      sr += r; sg += g; sb += b; opaque++;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const bk = buckets.get(key);
      if (bk) { bk[0]++; bk[1] += r; bk[2] += g; bk[3] += b; } else buckets.set(key, [1, r, g, b]);
    }
    if (!opaque) return { averageColor: null, palette: [], hasTransparency: true };

    const sorted = [...buckets.values()].sort((a, b) => b[0] - a[0]);
    const palette = [];
    for (const [count, r, g, b] of sorted) {
      const c = [r / count, g / count, b / count];
      const distinct = palette.every((p) => Math.hypot(p.rgb[0] - c[0], p.rgb[1] - c[1], p.rgb[2] - c[2]) > 48);
      if (distinct) palette.push({ rgb: c, hex: toHexColor(...c), percent: +(count / opaque * 100).toFixed(1) });
      if (palette.length === 5) break;
    }
    return {
      averageColor: toHexColor(sr / opaque, sg / opaque, sb / opaque),
      palette: palette.map(({ hex, percent }) => ({ hex, percent })),
      hasTransparency: hasAlpha,
    };
  }

  BS.analyzeImage = async function (file, url) {
    let source, width, height;
    try {
      source = await createImageBitmap(file);
      width = source.width; height = source.height;
    } catch (_) {
      source = await loadImg(url);
      width = source.naturalWidth; height = source.naturalHeight;
    }
    const info = {
      width, height,
      megapixels: +((width * height) / 1e6).toFixed(2),
      aspectRatio: aspectRatio(width, height),
      orientation: width > height ? 'Landscape' : width < height ? 'Portrait' : 'Square',
    };
    try {
      Object.assign(info, samplePalette(source, width, height));
    } catch (_) {
      info.paletteError = 'Colour sampling is not available for this image.';
    }
    if (source.close) source.close();
    return info;
  };

  /* ---------------------------------------------------------------- bytes */
  BS.analyzeBytes = function (bytes) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < bytes.length; i++) hist[bytes[i]]++;
    const n = bytes.length;
    let entropy = 0, distinct = 0, printable = 0, top = 0;
    for (let v = 0; v < 256; v++) {
      const c = hist[v];
      if (!c) continue;
      distinct++;
      const p = c / n;
      entropy -= p * Math.log2(p);
      if ((v >= 32 && v < 127) || v === 9 || v === 10 || v === 13) printable += c;
      if (c > hist[top]) top = v;
    }
    let label, kind;
    if (!n) { label = 'Empty file'; kind = 'muted'; }
    else if (entropy < 1) { label = 'Highly repetitive'; kind = 'low'; }
    else if (entropy < 5.5) { label = 'Text-like or structured'; kind = 'low'; }
    else if (entropy < 7.2) { label = 'Mixed binary data'; kind = 'mid'; }
    else { label = 'Compressed or encrypted'; kind = 'high'; }
    return {
      hist, entropy, distinct, nulls: hist[0],
      printableRatio: n ? printable / n : 0,
      mostCommon: { value: top, count: hist[top] },
      label, kind,
    };
  };

  /* ---------------------------------------------------------------- EXIF (JPEG photos) */
  const ORIENTATIONS = {
    1: 'Normal', 2: 'Mirrored', 3: 'Rotated 180°', 4: 'Mirrored + rotated 180°',
    5: 'Mirrored + rotated 90° CCW', 6: 'Rotated 90° CW', 7: 'Mirrored + rotated 90° CW', 8: 'Rotated 90° CCW',
  };
  const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

  function parseTiff(bytes, start) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const le = dv.getUint16(start) === 0x4949;
    const u16 = (o) => dv.getUint16(start + o, le);
    const u32 = (o) => dv.getUint32(start + o, le);
    if (u16(2) !== 42) return null;

    function readValue(type, count, off) {
      if (type === 2) {
        let str = '';
        for (let i = 0; i < count; i++) {
          const c = dv.getUint8(start + off + i);
          if (c === 0) break;
          str += String.fromCharCode(c);
        }
        return str.trim();
      }
      const vals = [];
      for (let i = 0; i < Math.min(count, 16); i++) {
        const o = off + i * TYPE_SIZE[type];
        if (type === 1 || type === 7) vals.push(dv.getUint8(start + o));
        else if (type === 3) vals.push(u16(o));
        else if (type === 4) vals.push(u32(o));
        else if (type === 9) vals.push(dv.getInt32(start + o, le));
        else if (type === 5) { const d = u32(o + 4); vals.push(d ? u32(o) / d : 0); }
        else if (type === 10) { const d = dv.getInt32(start + o + 4, le); vals.push(d ? dv.getInt32(start + o, le) / d : 0); }
      }
      return count === 1 ? vals[0] : vals;
    }

    function readIFD(ifdOff) {
      const tags = {};
      const n = u16(ifdOff);
      for (let i = 0; i < n && i < 512; i++) {
        const e = ifdOff + 2 + i * 12;
        const tag = u16(e), type = u16(e + 2), count = u32(e + 4);
        if (!TYPE_SIZE[type]) continue;
        const size = TYPE_SIZE[type] * count;
        try { tags[tag] = readValue(type, count, size > 4 ? u32(e + 8) : e + 8); } catch (_) { /* bad offset: skip tag */ }
      }
      return tags;
    }

    const ifd0 = readIFD(u32(4));
    let exif = {}, gps = {};
    try { if (ifd0[0x8769]) exif = readIFD(ifd0[0x8769]); } catch (_) { /* ignore */ }
    try { if (ifd0[0x8825]) gps = readIFD(ifd0[0x8825]); } catch (_) { /* ignore */ }

    const out = {};
    const set = (k, v) => { if (v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length)) out[k] = v; };
    set('camera', [ifd0[0x010f], ifd0[0x0110]].filter((x) => typeof x === 'string' && x).join(' '));
    set('lens', typeof exif[0xa434] === 'string' ? exif[0xa434] : undefined);
    set('software', typeof ifd0[0x0131] === 'string' ? ifd0[0x0131] : undefined);
    set('dateTaken', exif[0x9003] || ifd0[0x0132]);
    set('artist', typeof ifd0[0x013b] === 'string' ? ifd0[0x013b] : undefined);
    set('copyright', typeof ifd0[0x8298] === 'string' ? ifd0[0x8298] : undefined);
    if (ifd0[0x0112]) set('orientation', ORIENTATIONS[ifd0[0x0112]] || String(ifd0[0x0112]));
    const exp = exif[0x829a];
    if (typeof exp === 'number' && exp > 0) set('exposure', exp >= 1 ? `${+exp.toFixed(1)} s` : `1/${Math.round(1 / exp)} s`);
    if (typeof exif[0x829d] === 'number' && exif[0x829d] > 0) set('aperture', `f/${+exif[0x829d].toFixed(1)}`);
    const iso = Array.isArray(exif[0x8827]) ? exif[0x8827][0] : exif[0x8827];
    if (typeof iso === 'number') set('iso', iso);
    if (typeof exif[0x920a] === 'number' && exif[0x920a] > 0) set('focalLength', `${+exif[0x920a].toFixed(1)} mm`);
    if (typeof exif[0x9209] === 'number') set('flash', exif[0x9209] & 1 ? 'Fired' : 'Did not fire');

    const toDeg = (v) => (Array.isArray(v) && v.length === 3 ? v[0] + v[1] / 60 + v[2] / 3600 : null);
    const lat = toDeg(gps[2]), lon = toDeg(gps[4]);
    if (lat != null && lon != null && !(lat === 0 && lon === 0)) {
      out.gps = {
        latitude: +(gps[1] === 'S' ? -lat : lat).toFixed(6),
        longitude: +(gps[3] === 'W' ? -lon : lon).toFixed(6),
      };
      if (typeof gps[6] === 'number') out.gps.altitude = `${+gps[6].toFixed(1)} m`;
    }
    return Object.keys(out).length ? out : null;
  }

  /** Read camera/photo metadata from a JPEG's EXIF block. Returns null if there is none. */
  BS.parseExif = function (bytes) {
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
    let off = 2;
    try {
      while (off + 10 < bytes.length) {
        if (bytes[off] !== 0xff) return null;
        const marker = bytes[off + 1];
        if (marker === 0xda || marker === 0xd9) return null; // image data starts: no EXIF found
        const len = (bytes[off + 2] << 8) | bytes[off + 3];
        if (marker === 0xe1 && bytes[off + 4] === 0x45 && bytes[off + 5] === 0x78 && bytes[off + 6] === 0x69 &&
            bytes[off + 7] === 0x66 && bytes[off + 8] === 0 && bytes[off + 9] === 0) {
          return parseTiff(bytes, off + 10);
        }
        off += 2 + len;
      }
    } catch (_) {
      return null; // corrupt EXIF: ignore rather than fail the whole analysis
    }
    return null;
  };

  /* ---------------------------------------------------------------- ZIP listing */
  const ZIP_METHODS = { 0: 'Stored', 8: 'Deflate', 9: 'Deflate64', 12: 'BZIP2', 14: 'LZMA', 93: 'Zstandard', 95: 'XZ', 99: 'AES' };

  /** List a ZIP's contents from its central directory (no decompression needed). */
  BS.listZip = function (bytes, maxEntries = 1000) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = (o) => dv.getUint16(o, true), u32 = (o) => dv.getUint32(o, true);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
      if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) { eocd = i; break; }
    }
    if (eocd < 0) return { error: 'No ZIP directory found. The file may be truncated or damaged.' };
    const total = u16(eocd + 10), cdOff = u32(eocd + 16);
    if (cdOff === 0xffffffff || total === 0xffff) return { error: 'This is a ZIP64 archive (very large). Listing is not supported yet.' };

    const utf8 = new TextDecoder('utf-8'), legacy = new TextDecoder('windows-1252');
    const entries = [];
    let p = cdOff, totalSize = 0, totalCompressed = 0, encrypted = 0, unsafe = 0;
    try {
      for (let k = 0; k < total; k++) {
        if (u32(p) !== 0x02014b50) break;
        const flags = u16(p + 8), method = u16(p + 10), time = u16(p + 12), date = u16(p + 14);
        const csize = u32(p + 20), usize = u32(p + 24);
        const nlen = u16(p + 28), xlen = u16(p + 30), clen = u16(p + 32);
        const nameBytes = bytes.subarray(p + 46, p + 46 + nlen);
        const name = (flags & 0x800 ? utf8 : legacy).decode(nameBytes);
        const isDir = name.endsWith('/');
        totalSize += usize;
        totalCompressed += csize;
        if (flags & 1) encrypted++;
        if (/(^|[\\/])\.\.([\\/]|$)/.test(name) || /^([a-z]:)?[\\/]/i.test(name)) unsafe++;
        if (entries.length < maxEntries) {
          const pad = (x) => String(x).padStart(2, '0');
          entries.push({
            name, isDir, size: usize, compressed: csize, encrypted: !!(flags & 1),
            method: ZIP_METHODS[method] || `Method ${method}`,
            modified: `${((date >> 9) & 0x7f) + 1980}-${pad((date >> 5) & 0xf)}-${pad(date & 0x1f)} ${pad(time >> 11)}:${pad((time >> 5) & 0x3f)}`,
          });
        }
        p += 46 + nlen + xlen + clen;
      }
    } catch (_) { /* stop at damaged entry; keep what we have */ }
    const files = entries.filter((e) => !e.isDir).length;
    return {
      totalEntries: total,
      files,
      folders: entries.length - files,
      listed: entries.length,
      totalSize,
      totalCompressed,
      ratio: totalCompressed ? +(totalSize / totalCompressed).toFixed(1) : null,
      encryptedEntries: encrypted,
      unsafePaths: unsafe,
      entries,
    };
  };

  /* ---------------------------------------------------------------- diff */
  /** Line diff using a longest-common-subsequence table. Keep inputs ≤ ~2000 lines each. */
  BS.diffLines = function (a, b) {
    // trim shared start/end first so the table stays small
    let pre = 0;
    while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
    let suf = 0;
    while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
    const A = a.slice(pre, a.length - suf), B = b.slice(pre, b.length - suf);
    const n = A.length, m = B.length, w = m + 1;
    const dp = new Uint16Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i * w + j] = A[i] === B[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
      }
    }
    const ops = [];
    for (let k = 0; k < pre; k++) ops.push({ t: '=', a: k + 1, b: k + 1, text: a[k] });
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { ops.push({ t: '=', a: pre + i + 1, b: pre + j + 1, text: A[i] }); i++; j++; }
      else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) { ops.push({ t: '-', a: pre + i + 1, text: A[i] }); i++; }
      else { ops.push({ t: '+', b: pre + j + 1, text: B[j] }); j++; }
    }
    while (i < n) { ops.push({ t: '-', a: pre + i + 1, text: A[i] }); i++; }
    while (j < m) { ops.push({ t: '+', b: pre + j + 1, text: B[j] }); j++; }
    for (let k = 0; k < suf; k++) {
      const ai = a.length - suf + k, bi = b.length - suf + k;
      ops.push({ t: '=', a: ai + 1, b: bi + 1, text: a[ai] });
    }
    return ops;
  };
})();
