/* ByteSage — reports: JSON, Markdown and a short plain-text summary. */
(function () {
  'use strict';
  const BS = window.BS;

  BS.buildReport = function (entry) {
    const f = entry.file, d = entry.detected, b = entry.bytes;
    const report = {
      generator: 'ByteSage',
      generatedAt: new Date().toISOString(),
      file: {
        name: f.name,
        sizeBytes: f.size,
        sizeHuman: BS.formatBytes(f.size),
        extension: BS.extOf(f.name) || null,
        browserMime: f.type || null,
        lastModified: new Date(f.lastModified).toISOString(),
      },
      detection: {
        type: d.name,
        mime: d.mime,
        category: d.category,
        method: d.method,
        extensionMismatch: d.mismatch,
        note: d.mismatchReason || null,
      },
      hashes: entry.hashes,
      bytes: {
        entropy: +b.entropy.toFixed(4),
        verdict: b.label,
        printableRatio: +b.printableRatio.toFixed(4),
        nullBytes: b.nulls,
        distinctByteValues: b.distinct,
      },
    };
    if (entry.encoding) report.encoding = entry.encoding;
    if (entry.textStats) report.text = entry.textStats;
    if (entry.json) {
      const { value, ...rest } = entry.json; // the parsed value itself can be huge
      report.json = rest;
    }
    if (entry.csv) {
      const { preview, ...rest } = entry.csv;
      report.csv = rest;
    }
    if (entry.image) report.image = entry.image;
    if (entry.exif) report.exif = entry.exif;
    if (entry.zip) report.archive = entry.zip;
    if (entry.path && entry.path !== f.name) report.file.path = entry.path;
    if (entry.dups && entry.dups.length) report.duplicates = entry.dups;
    return report;
  };

  const esc = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const row = (k, v) => `| ${esc(k)} | ${esc(v == null ? '—' : v)} |`;

  BS.toMarkdown = function (r) {
    const out = [];
    out.push(`# ByteSage report: ${r.file.name}`, '', `_Generated ${r.generatedAt}_`, '');
    out.push('## File', '', '| Property | Value |', '| --- | --- |',
      row('Name', r.file.path || r.file.name),
      row('Size', `${r.file.sizeHuman} (${r.file.sizeBytes.toLocaleString()} bytes)`),
      row('Detected type', `${r.detection.type} (${r.detection.mime})`),
      row('Category', r.detection.category),
      row('Detection method', r.detection.method),
      row('Browser MIME', r.file.browserMime),
      row('Extension', r.file.extension),
      row('Extension check', r.detection.extensionMismatch ? `⚠️ ${r.detection.note}` : 'OK'),
      row('Last modified', r.file.lastModified));
    if (r.encoding) out.push(row('Encoding', r.encoding));
    out.push('', '## Hashes', '', '| Algorithm | Value |', '| --- | --- |',
      row('SHA-1', '`' + r.hashes.sha1 + '`'),
      row('SHA-256', '`' + r.hashes.sha256 + '`'),
      row('SHA-384', '`' + r.hashes.sha384 + '`'),
      row('SHA-512', '`' + r.hashes.sha512 + '`'));
    out.push('', '## Byte analysis', '', '| Metric | Value |', '| --- | --- |',
      row('Entropy', `${r.bytes.entropy} / 8 — ${r.bytes.verdict}`),
      row('Printable bytes', (r.bytes.printableRatio * 100).toFixed(1) + '%'),
      row('Null bytes', r.bytes.nullBytes.toLocaleString()),
      row('Distinct byte values', `${r.bytes.distinctByteValues} / 256`));
    if (r.text) {
      const t = r.text;
      out.push('', '## Text', '', '| Metric | Value |', '| --- | --- |',
        row('Lines', t.lines.toLocaleString()), row('Blank lines', t.blankLines.toLocaleString()),
        row('Words', t.words.toLocaleString()), row('Unique words', t.uniqueWords.toLocaleString()),
        row('Characters', t.characters.toLocaleString()), row('Line endings', t.lineEndings),
        row('Reading time', `${t.readingMinutes} min`));
      if (t.topWords.length) out.push('', '**Top words:** ' + t.topWords.map(([w, c]) => `${w} (${c})`).join(', '));
    }
    if (r.json) {
      const j = r.json;
      out.push('', '## JSON', '');
      if (j.valid) out.push(`Valid JSON. Root is ${j.rootType}${j.rootSize != null ? ` with ${j.rootSize} entries` : ''}, depth ${j.depth}, ${j.totalKeys} keys (${j.uniqueKeys} unique).`);
      else out.push(`❌ Invalid JSON: ${j.error}`);
    }
    if (r.csv) {
      const c = r.csv;
      out.push('', '## CSV', '', `${c.rows.toLocaleString()} rows × ${c.columns} columns, ${c.delimiterName}-separated.`, '',
        '| Column | Type | Filled | Empty | Unique | Min | Max | Mean |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
      for (const s of c.columnStats) {
        out.push(`| ${esc(s.name)} | ${s.type} | ${s.filled} | ${s.empty} | ${s.unique}${s.uniqueCapped ? '+' : ''} | ${s.min ?? ''} | ${s.max ?? ''} | ${s.mean != null ? +s.mean.toFixed(3) : ''} |`);
      }
    }
    if (r.image && !r.image.error) {
      const i = r.image;
      out.push('', '## Image', '', '| Metric | Value |', '| --- | --- |',
        row('Dimensions', `${i.width} × ${i.height} px`), row('Megapixels', i.megapixels),
        row('Aspect ratio', i.aspectRatio), row('Orientation', i.orientation));
      if (i.averageColor) out.push(row('Average colour', i.averageColor));
      if (i.palette && i.palette.length) out.push(row('Palette', i.palette.map((p) => `${p.hex} (${p.percent}%)`).join(', ')));
    }
    if (r.exif) {
      out.push('', '## Photo metadata (EXIF)', '', '| Field | Value |', '| --- | --- |');
      for (const [k, v] of Object.entries(r.exif)) {
        out.push(row(k, k === 'gps' ? `${v.latitude}, ${v.longitude}${v.altitude ? ` (${v.altitude})` : ''}` : v));
      }
    }
    if (r.archive && !r.archive.error) {
      const a = r.archive;
      out.push('', '## Archive contents', '',
        `${a.files.toLocaleString()} files, ${BS.formatBytes(a.totalSize)} unpacked, ${BS.formatBytes(a.totalCompressed)} packed${a.ratio ? ` (${a.ratio}×)` : ''}.`);
      if (a.unsafePaths) out.push('', `⚠️ ${a.unsafePaths} entries have unsafe paths.`);
      out.push('', '| Path | Size |', '| --- | --- |');
      a.entries.filter((x) => !x.isDir).slice(0, 100).forEach((x) => out.push(row(x.name, BS.formatBytes(x.size))));
      if (a.files > 100) out.push('', `_…and ${a.files - 100} more._`);
    }
    if (r.duplicates) out.push('', '## Duplicates', '', 'Identical content to: ' + r.duplicates.join(', '));
    out.push('');
    return out.join('\n');
  };

  BS.toSummary = function (r) {
    const lines = [
      `${r.file.name} — ${r.detection.type}, ${r.file.sizeHuman}`,
      `SHA-256: ${r.hashes.sha256}`,
      `Entropy: ${r.bytes.entropy}/8 (${r.bytes.verdict})`,
    ];
    if (r.detection.extensionMismatch) lines.push(`Warning: ${r.detection.note}`);
    if (r.text) lines.push(`Text: ${r.text.lines} lines, ${r.text.words} words`);
    if (r.json) lines.push(r.json.valid ? `JSON: valid, depth ${r.json.depth}` : `JSON: invalid (${r.json.error})`);
    if (r.csv) lines.push(`CSV: ${r.csv.rows} rows × ${r.csv.columns} columns`);
    if (r.image && r.image.width) lines.push(`Image: ${r.image.width}×${r.image.height}`);
    return lines.join('\n');
  };

  BS.download = function (filename, content, mime) {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };
})();
