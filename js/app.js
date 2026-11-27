/* ByteSage — app wiring: file intake, state, and rendering of the Insight / Compare / History views. */
(function () {
  'use strict';
  const { el, views: V, LIMITS } = BS;

  const ICONS = {
    text: '📄', data: '📊', image: '🖼️', audio: '🎵', video: '🎬', archive: '🗜️', document: '📕',
    executable: '⚙️', font: '🔤', database: '🗃️', binary: '🧩', empty: '⬜',
  };
  const TABS = [['overview', 'Overview'], ['hashes', 'Hashes'], ['content', 'Content'], ['bytes', 'Bytes'], ['preview', 'Preview'], ['export', 'Export']];
  const HISTORY_KEY = 'bytesage.history';
  const THEME_KEY = 'bytesage.theme';

  const state = {
    files: [], selectedId: null, view: 'insight', tab: 'overview', hexLen: 512,
    cmpA: null, cmpB: null, diff: null,
  };
  let nextId = 1;

  const $ = (sel) => document.querySelector(sel);
  const dropzone = $('#dropzone'), fileInput = $('#file-input'), listEl = $('#file-list');
  const countEl = $('#file-count'), tabsEl = $('#tabs'), body = $('#panel-body'), themeBtn = $('#theme-toggle');

  /* ------------------------------------------------------------ theme */
  let theme = BS.storage.get(THEME_KEY) || (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  function applyTheme() {
    document.documentElement.dataset.theme = theme;
    themeBtn.textContent = theme === 'dark' ? '☀️ Light' : '🌙 Dark';
    themeBtn.setAttribute('aria-label', `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`);
  }
  applyTheme();
  themeBtn.addEventListener('click', () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    BS.storage.set(THEME_KEY, theme);
    applyTheme();
    renderPanel(); // the histogram reads theme colours
  });

  /* ------------------------------------------------------------ file intake */
  dropzone.addEventListener('click', () => fileInput.click());
  dropzone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
  });
  fileInput.addEventListener('change', () => { addFiles(fileInput.files); fileInput.value = ''; });

  const folderInput = $('#folder-input');
  $('#add-folder').addEventListener('click', () => folderInput.click());
  folderInput.addEventListener('change', () => {
    const items = Array.from(folderInput.files)
      .filter((f) => !SKIP_DIRS.some((d) => f.webkitRelativePath.split('/').includes(d)))
      .map((f) => ({ file: f, path: f.webkitRelativePath || f.name }));
    addFiles(capFiles(items));
    folderInput.value = '';
  });

  /* ------------------------------------------------------------ folders */
  const MAX_FILES = 500;
  const SKIP_DIRS = ['.git', 'node_modules', '__pycache__', '.venv'];

  function capFiles(items) {
    if (items.length > MAX_FILES) BS.toast(`Only the first ${MAX_FILES} files were added.`);
    return items.slice(0, MAX_FILES);
  }

  /** Turn a drop into files, walking into any dropped folders. */
  async function filesFromDrop(dt) {
    // webkitGetAsEntry must be called synchronously, before any await
    const entries = Array.from(dt.items || [])
      .filter((i) => i.kind === 'file' && i.webkitGetAsEntry)
      .map((i) => i.webkitGetAsEntry())
      .filter(Boolean);
    if (!entries.length || entries.every((e) => e.isFile)) return Array.from(dt.files);

    const out = [];
    async function walk(entry, prefix) {
      if (out.length > MAX_FILES) return;
      if (entry.isFile) {
        const file = await new Promise((res, rej) => entry.file(res, rej));
        out.push({ file, path: prefix + file.name });
      } else if (entry.isDirectory && !SKIP_DIRS.includes(entry.name)) {
        const reader = entry.createReader();
        let batch;
        do {
          batch = await new Promise((res, rej) => reader.readEntries(res, rej));
          for (const child of batch) await walk(child, prefix + entry.name + '/');
        } while (batch.length);
      }
    }
    for (const entry of entries) await walk(entry, '');
    return capFiles(out);
  }

  /* ------------------------------------------------------------ installable app (PWA) */
  if (location.protocol.startsWith('http')) {
    document.head.append(el('link', { rel: 'manifest', href: 'manifest.webmanifest' }));
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  let installPrompt = null;
  const installBtn = $('#install-btn');
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    installBtn.hidden = false;
  });
  installBtn.addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    installBtn.hidden = true;
  });

  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => { if (hasFiles(e)) { dragDepth++; document.body.classList.add('dragging'); } });
  window.addEventListener('dragleave', (e) => {
    if (!hasFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) document.body.classList.remove('dragging');
  });
  window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    document.body.classList.remove('dragging');
    filesFromDrop(e.dataTransfer).then(addFiles).catch(() => addFiles(e.dataTransfer.files));
  });

  $('#clear-all').addEventListener('click', () => {
    state.files.forEach((f) => f.url && URL.revokeObjectURL(f.url));
    state.files = [];
    state.selectedId = null;
    state.diff = null;
    renderAll();
  });

  document.querySelectorAll('[data-view]').forEach((b) =>
    b.addEventListener('click', () => { state.view = b.dataset.view; renderAll(); }));

  tabsEl.addEventListener('keydown', (ev) => {
    if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft') return;
    const i = TABS.findIndex((t) => t[0] === state.tab);
    state.tab = TABS[(i + (ev.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length][0];
    renderPanel();
    const t = document.getElementById('tab-' + state.tab);
    if (t) t.focus();
  });

  async function addFiles(list) {
    // accepts File objects or { file, path } items (from folders)
    const items = Array.from(list || []).map((x) => (x instanceof File ? { file: x, path: x.name } : x));
    if (!items.length) return;
    const entries = items.map(({ file, path }) => ({ id: nextId++, file, path, status: 'queued', dups: [] }));
    state.files.push(...entries);
    state.selectedId = entries[0].id;
    state.view = 'insight';
    state.tab = 'overview';
    state.hexLen = 512;
    renderAll();
    for (const entry of entries) {
      if (!state.files.includes(entry)) continue; // removed while waiting
      await analyze(entry);
      if (!state.files.includes(entry)) { if (entry.url) URL.revokeObjectURL(entry.url); continue; }
      renderSidebar();
      if (state.view !== 'insight' || entry.id === state.selectedId) renderPanel();
    }
  }

  async function analyze(entry) {
    entry.status = 'working';
    renderSidebar();
    const f = entry.file;
    try {
      if (f.size > LIMITS.maxBytes) {
        throw new Error(`This file is ${BS.formatBytes(f.size)}. ByteSage analyses files up to ${BS.formatBytes(LIMITS.maxBytes)}.`);
      }
      let buffer;
      try { buffer = await f.arrayBuffer(); }
      catch (_) { throw new Error('The browser could not read this item. Folders are not supported — drop the files inside instead.'); }
      const bytes = new Uint8Array(buffer);

      entry.head = bytes.slice(0, LIMITS.headBytes);
      entry.hashes = await BS.hashAll(buffer);
      entry.detected = BS.detect(bytes, f);
      entry.bytes = BS.analyzeBytes(bytes);
      entry.url = URL.createObjectURL(f);

      if (entry.detected.isText) {
        if (f.size <= LIMITS.maxTextBytes) {
          const { text, encoding } = BS.decodeText(bytes);
          entry.encoding = encoding;
          entry.textStats = BS.analyzeText(text);
          entry.previewText = text.slice(0, LIMITS.previewTextChars);
          entry.previewTruncated = text.length > LIMITS.previewTextChars;
          if (entry.detected.subtype === 'json') entry.json = BS.analyzeJSON(text);
          if (entry.detected.subtype === 'csv') entry.csv = BS.analyzeCSV(text, BS.extOf(f.name));
        } else {
          entry.textSkipped = true;
        }
      }
      if (entry.detected.container === 'zip') entry.zip = BS.listZip(bytes);
      if (entry.detected.mime === 'image/jpeg') entry.exif = BS.parseExif(bytes);
      if (entry.detected.category === 'image') {
        // a damaged image can leave the browser's decoder hanging; don't let it block the queue
        const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('The image took too long to decode. It may be damaged.')), 8000));
        try { entry.image = await Promise.race([BS.analyzeImage(f, entry.url), timeout]); }
        catch (err) { entry.image = { error: err.message || String(err) }; }
      }
      entry.status = 'done';
      addToHistory(entry);
    } catch (err) {
      entry.status = 'error';
      entry.error = err.message || String(err);
    }
  }

  function computeDuplicates() {
    const groups = new Map();
    for (const e of state.files) {
      if (e.status !== 'done') continue;
      if (!groups.has(e.hashes.sha256)) groups.set(e.hashes.sha256, []);
      groups.get(e.hashes.sha256).push(e);
    }
    for (const e of state.files) {
      const g = e.status === 'done' ? groups.get(e.hashes.sha256) : [];
      e.dups = g.filter((o) => o !== e).map((o) => o.path);
    }
  }

  function select(id) {
    state.selectedId = id;
    state.view = 'insight';
    state.hexLen = 512;
    renderAll();
  }

  function removeFile(id) {
    const i = state.files.findIndex((f) => f.id === id);
    if (i < 0) return;
    const [gone] = state.files.splice(i, 1);
    if (gone.url) URL.revokeObjectURL(gone.url);
    if (state.selectedId === id) {
      const next = state.files[i] || state.files[i - 1];
      state.selectedId = next ? next.id : null;
      state.hexLen = 512;
    }
    state.diff = null;
    renderAll();
  }

  const current = () => state.files.find((f) => f.id === state.selectedId);

  /* ------------------------------------------------------------ history */
  function addToHistory(e) {
    const list = BS.storage.get(HISTORY_KEY, []);
    const item = { name: e.path, size: e.file.size, type: e.detected.name, sha256: e.hashes.sha256, date: new Date().toISOString() };
    const filtered = list.filter((h) => !(h.sha256 === item.sha256 && h.name === item.name));
    BS.storage.set(HISTORY_KEY, [item, ...filtered].slice(0, 25));
  }

  /* ------------------------------------------------------------ rendering */
  function renderAll() { renderSidebar(); renderPanel(); }

  function renderSidebar() {
    computeDuplicates();
    countEl.textContent = state.files.length;
    $('#clear-all').hidden = !state.files.length;
    if (!state.files.length) {
      listEl.replaceChildren(el('li', { class: 'file-empty', text: 'No files yet. Your list appears here.' }));
      return;
    }
    listEl.replaceChildren(...state.files.map((e) => {
      const d = e.detected;
      const icon = e.status === 'done' ? ICONS[d.category] || ICONS.binary : e.status === 'error' ? '⚠️' : '⏳';
      const meta = e.status === 'done' ? `${BS.formatBytes(e.file.size)} · ${d.name}`
        : e.status === 'error' ? 'Could not analyse' : 'Analysing…';
      const selected = e.id === state.selectedId && state.view === 'insight';
      return el('li', { class: 'file-item' + (selected ? ' selected' : '') },
        el('button', { class: 'file-main', type: 'button', title: e.path, 'aria-current': selected ? 'true' : null, onclick: () => select(e.id) },
          el('span', { class: 'file-icon', 'aria-hidden': 'true', text: icon }),
          el('span', { class: 'file-text' },
            el('span', { class: 'file-name', text: e.path }),
            el('span', { class: 'file-meta', text: meta })),
          el('span', { class: 'file-badges' },
            d && d.mismatch ? V.badge('mismatch', 'warn') : null,
            e.dups.length ? V.badge('duplicate', 'info') : null)),
        el('button', { class: 'icon-btn', type: 'button', title: 'Remove', 'aria-label': `Remove ${e.path}`, text: '×', onclick: () => removeFile(e.id) }));
    }));
  }

  function renderPanel() {
    document.querySelectorAll('[data-view]').forEach((b) => {
      const on = b.dataset.view === state.view;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    tabsEl.hidden = true;
    tabsEl.replaceChildren();

    if (state.view === 'compare') return body.replaceChildren(renderCompare());
    if (state.view === 'history') return body.replaceChildren(renderHistory());

    const e = current();
    if (!e) return body.replaceChildren(renderWelcome());
    if (e.status === 'error') {
      return body.replaceChildren(V.card(e.path, V.alert('danger', 'Could not analyse this file.', e.error)));
    }
    if (e.status !== 'done') {
      return body.replaceChildren(V.card(null,
        el('div', { class: 'loading' }, el('div', { class: 'spinner', 'aria-hidden': 'true' }), el('p', { text: `Reading ${e.path}…` }))));
    }

    tabsEl.hidden = false;
    tabsEl.replaceChildren(...TABS.map(([id, label]) =>
      el('button', {
        type: 'button', role: 'tab', id: 'tab-' + id, class: 'tab' + (state.tab === id ? ' active' : ''),
        'aria-selected': String(state.tab === id), tabindex: state.tab === id ? '0' : '-1', text: label,
        onclick: () => { state.tab = id; renderPanel(); },
      })));
    const renderers = { overview: renderOverview, hashes: renderHashes, content: renderContent, bytes: renderBytes, preview: renderPreview, export: renderExport };
    body.replaceChildren(renderers[state.tab](e));
  }

  function renderWelcome() {
    const feature = (icon, title, text) =>
      el('div', { class: 'feature' }, el('span', { class: 'feature-icon', 'aria-hidden': 'true', text: icon }),
        el('strong', { text: title }), el('span', { class: 'muted small', text }));
    return el('div', { class: 'welcome' },
      el('h2', { text: 'Drop a file. Learn its story.' }),
      el('p', { class: 'muted', text: 'ByteSage looks inside any file and tells you what it really is, whether it has been changed, and what it contains. Everything happens in this browser tab. Nothing is uploaded.' }),
      el('button', { class: 'btn primary', type: 'button', text: 'Choose files', onclick: () => fileInput.click() }),
      el('div', { class: 'features' },
        feature('🧬', 'True type detection', 'Reads magic bytes and warns when a file\'s extension lies.'),
        feature('🔑', 'Four fingerprints', 'SHA-1, SHA-256, SHA-384 and SHA-512, with a verify box.'),
        feature('📊', 'Content insight', 'Text stats, JSON trees, CSV column profiles and image palettes.'),
        feature('🌡️', 'Entropy and hex', 'See if data is text, binary, compressed or encrypted.'),
        feature('👯', 'Duplicates and compare', 'Spot identical files and diff two text files line by line.'),
        feature('📤', 'Export', 'Download a JSON or Markdown report, or copy a summary.')));
  }

  const plural = (count, one, many) => `${count.toLocaleString()} ${count === 1 ? one : many}`;
  const mp = (x) => (x > 0 && x < 0.01 ? '< 0.01 MP' : x + ' MP');

  function sageNotes(e) {
    const notes = [];
    const d = e.detected, b = e.bytes, n = BS.formatNumber;
    if (e.dups.length) notes.push(['info', `Byte-for-byte identical to: ${e.dups.join(', ')}.`]);
    if (e.file.size === 0) notes.push(['info', 'This file is empty (0 bytes).']);
    else notes.push([b.kind === 'high' && e.detected.isText ? 'warn' : 'info', `Entropy is ${b.entropy.toFixed(2)} / 8, which means: ${b.label.toLowerCase()}.`]);
    if (e.textStats && e.textStats.lines) {
      const t = e.textStats;
      notes.push(['info', `${n(t.lines)} lines and ${n(t.words)} words, about ${t.readingMinutes} min to read. Encoding: ${e.encoding}.`]);
    }
    if (e.json) {
      notes.push(e.json.valid
        ? ['ok', `Valid JSON, ${e.json.depth} level${e.json.depth === 1 ? '' : 's'} deep with ${n(e.json.totalKeys)} keys.`]
        : ['warn', `Invalid JSON${e.json.line ? ` near line ${e.json.line}, column ${e.json.column}` : ''}. See the Content tab.`]);
    }
    if (e.csv) {
      notes.push(['info', `Table with ${n(e.csv.rows)} rows × ${e.csv.columns} columns, ${e.csv.delimiterName}-separated.`]);
      if (e.csv.inconsistentRows) notes.push(['warn', `${n(e.csv.inconsistentRows)} rows have a different number of fields than the header.`]);
    }
    if (e.image && !e.image.error) notes.push(['info', `${e.image.width} × ${e.image.height} px (${mp(e.image.megapixels)}), ${e.image.orientation.toLowerCase()}, aspect ${e.image.aspectRatio}.`]);
    if (d.category === 'executable') notes.push(['warn', 'This is a program. Only run it if you trust where it came from.']);
    if (d.category === 'archive') notes.push(['info', 'This is a compressed archive. Its high entropy is normal.']);
    if (e.exif) {
      if (e.exif.camera) notes.push(['info', `Photo taken with ${e.exif.camera}${e.exif.dateTaken ? ` on ${e.exif.dateTaken}` : ''}.`]);
      if (e.exif.gps) notes.push(['warn', 'This photo contains GPS coordinates showing where it was taken. Remove location data before sharing it publicly.']);
    }
    if (e.zip && !e.zip.error) {
      notes.push(['info', `Archive holds ${n(e.zip.files)} files (${BS.formatBytes(e.zip.totalSize)} unpacked).`]);
      if (e.zip.unsafePaths) notes.push(['warn', `${plural(e.zip.unsafePaths, "entry has", "entries have")} unsafe paths (like "../") that could write outside the extract folder.`]);
      if (e.zip.ratio > 100) notes.push(['warn', `Unusually high compression (${e.zip.ratio}×). This can be a "zip bomb" that fills your disk when extracted.`]);
      if (e.zip.encryptedEntries) notes.push(['info', `${plural(e.zip.encryptedEntries, "entry is", "entries are")} password-protected.`]);
    }
    if (e.textSkipped) notes.push(['info', `Text analysis skipped: the file is over ${BS.formatBytes(LIMITS.maxTextBytes)}.`]);
    return notes;
  }

  function renderOverview(e) {
    const f = e.file, d = e.detected, ext = BS.extOf(f.name);
    const extBadge = !ext ? V.badge('no extension', 'muted') : d.mismatch ? V.badge('extension mismatch', 'warn') : V.badge('extension matches', 'ok');
    const hero = el('section', { class: 'card file-hero' },
      el('div', { class: 'hero-icon', 'aria-hidden': 'true', text: ICONS[d.category] || ICONS.binary }),
      el('div', { class: 'hero-text' },
        el('h2', { text: e.path }),
        el('p', { class: 'muted', text: `${d.name} · ${BS.formatBytes(f.size)}` }),
        el('div', { class: 'badge-row' }, V.badge(d.category), extBadge,
          e.dups.length ? V.badge(`${e.dups.length} duplicate${e.dups.length > 1 ? 's' : ''}`, 'info') : null)));

    const icon = { warn: '⚠️', ok: '✅', info: '💡' };
    const notes = V.card('Sage notes',
      el('ul', { class: 'notes' }, sageNotes(e).map(([kind, text]) =>
        el('li', { class: 'note ' + kind }, el('span', { 'aria-hidden': 'true', text: icon[kind] }), el('span', { text })))));

    const details = V.card('Details', V.stats([
      ['Size', BS.formatBytes(f.size)],
      ['Exact bytes', f.size.toLocaleString()],
      ['Detected type', d.name],
      ['Detected MIME', d.mime, { mono: true }],
      ['Browser MIME', f.type || 'not reported', { mono: true }],
      ['Extension', ext ? '.' + ext : 'none'],
      ['Expected extension', d.expectedExt.length ? d.expectedExt.map((x) => '.' + x).join(' ') : null],
      ['Detection method', d.method],
      ['Last modified', new Date(f.lastModified).toLocaleString()],
      e.encoding ? ['Encoding', e.encoding] : null,
      ['SHA-256', e.hashes.sha256.slice(0, 16) + '…', { mono: true }],
    ]));

    return el('div', { class: 'stack' }, hero, d.mismatch ? V.alert('warn', 'Extension mismatch.', d.mismatchReason) : null, notes, details);
  }

  function renderHashes(e) {
    const algos = [['SHA-1', 'sha1'], ['SHA-256', 'sha256'], ['SHA-384', 'sha384'], ['SHA-512', 'sha512']];
    const list = el('div', { class: 'hash-list' }, algos.map(([label, k]) =>
      el('div', { class: 'hash-row' },
        el('span', { class: 'hash-algo', text: label }),
        el('code', { class: 'hash-value', text: e.hashes[k] }),
        el('button', { class: 'btn small', type: 'button', text: 'Copy', onclick: () => BS.copy(e.hashes[k], label + ' copied') }))));

    const result = el('div', { class: 'verify-result', 'aria-live': 'polite' });
    const input = el('input', {
      type: 'text', class: 'input mono', spellcheck: 'false', autocomplete: 'off',
      placeholder: 'Paste the hash from a download page…', 'aria-label': 'Expected hash',
      oninput: () => {
        const v = input.value.trim().toLowerCase().replace(/\s+/g, '');
        if (!v) return result.replaceChildren();
        const match = algos.find(([, k]) => e.hashes[k] === v);
        if (match) return result.replaceChildren(V.alert('ok', 'Match.', `This is exactly the expected file (${match[0]}).`));
        if (/^[0-9a-f]{32}$/.test(v)) return result.replaceChildren(V.alert('warn', 'That looks like MD5.', 'Browsers do not support MD5 hashing. Ask for a SHA-256 hash instead.'));
        if (/^[0-9a-f]+$/.test(v) && [40, 64, 96, 128].includes(v.length)) {
          return result.replaceChildren(V.alert('danger', 'No match.', 'This file is different from the one the hash describes. It may be corrupted or tampered with.'));
        }
        result.replaceChildren(V.alert('warn', 'Not a SHA hash.', 'Expected 40, 64, 96 or 128 hexadecimal characters.'));
      },
    });

    return el('div', { class: 'stack' },
      V.card('Fingerprints', list,
        V.note('A hash is a fingerprint of the file\'s bytes. Change a single bit and every hash changes completely.')),
      V.card('Verify a download', el('label', { class: 'field' }, input), result));
  }

  function renderText(e) {
    const t = e.textStats, n = BS.formatNumber;
    return V.card('Text statistics',
      V.stats([
        ['Lines', n(t.lines)], ['Blank lines', n(t.blankLines)],
        ['Words', n(t.words)], ['Unique words', n(t.uniqueWords)],
        ['Characters', n(t.characters)], ['Non-whitespace', n(t.nonWhitespace)],
        ['Avg line length', n(t.avgLineLength, 1)], ['Longest line', t.longestLine.line ? `${n(t.longestLine.length)} chars (line ${t.longestLine.line})` : '—'],
        ['Line endings', t.lineEndings], ['Encoding', e.encoding],
        ['Reading time', t.readingMinutes ? `${t.readingMinutes} min` : '—'],
      ]),
      t.topWords.length ? el('div', {}, el('h4', { class: 'sub', text: 'Most used words' }), V.bars(t.topWords)) : null);
  }

  function renderJSON(e) {
    const j = e.json, n = BS.formatNumber;
    if (!j.valid) {
      return V.card('JSON',
        V.alert('danger', 'Invalid JSON.', j.error),
        j.line ? V.stats([['Line', j.line], ['Column', j.column]]) : null,
        j.context ? el('pre', { class: 'code-snippet', text: j.context.text + '\n' + ' '.repeat(Math.max(0, j.context.caret)) + '^' }) : null);
    }
    const tc = j.typeCounts;
    const prettyBox = el('div');
    const prettyBtn = el('button', {
      class: 'btn small', type: 'button', text: 'Show pretty-printed JSON',
      onclick: () => {
        if (prettyBox.firstChild) { prettyBox.replaceChildren(); prettyBtn.textContent = 'Show pretty-printed JSON'; return; }
        const pretty = JSON.stringify(j.value, null, 2);
        prettyBox.replaceChildren(
          el('div', { class: 'row-actions' }, el('button', { class: 'btn small', type: 'button', text: 'Copy', onclick: () => BS.copy(pretty, 'Pretty JSON copied') })),
          el('pre', { class: 'code-block', text: pretty.length > LIMITS.previewTextChars ? pretty.slice(0, LIMITS.previewTextChars) + '\n… (truncated)' : pretty }));
        prettyBtn.textContent = 'Hide pretty-printed JSON';
      },
    });
    return V.card('JSON',
      V.alert('ok', 'Valid JSON.', ''),
      V.stats([
        ['Root type', j.rootType], ['Root entries', j.rootSize != null ? n(j.rootSize) : '—'],
        ['Max depth', j.depth], ['Total keys', n(j.totalKeys)], ['Unique keys', n(j.uniqueKeys)],
        ['Objects', n(tc.object)], ['Arrays', n(tc.array)], ['Strings', n(tc.string)],
        ['Numbers', n(tc.number)], ['Booleans', n(tc.boolean)], ['Nulls', n(tc.null)],
      ]),
      el('h4', { class: 'sub', text: 'Tree (click to expand)' }),
      V.jsonTree(j.value),
      el('div', { class: 'row-actions' }, prettyBtn),
      prettyBox);
  }

  function renderCSV(e) {
    const c = e.csv, n = BS.formatNumber;
    const overview = V.card('Table overview',
      V.stats([
        ['Rows (excluding header)', n(c.rows)], ['Columns', c.columns],
        ['Delimiter', c.delimiterName], ['Rows with wrong field count', n(c.inconsistentRows)],
      ]),
      c.truncated ? V.note('Only the first 200,000 rows were analysed.') : null);
    if (!c.rows && !c.columns) return [overview];
    const typeBadge = (t) => V.badge(t, 'type-' + t);
    const columns = V.card('Column profile', V.table(
      ['Column', 'Type', 'Filled', 'Empty', 'Unique', 'Min', 'Max', 'Mean'],
      c.columnStats.map((s) => [
        s.name, typeBadge(s.type), n(s.filled), n(s.empty), n(s.unique) + (s.uniqueCapped ? '+' : ''),
        s.min != null ? n(s.min, 4) : '', s.max != null ? n(s.max, 4) : '', s.mean != null ? n(s.mean, 3) : '',
      ])));
    const preview = V.card(`First ${Math.min(20, c.rows)} rows`,
      V.table(c.header, c.preview.map((r) => c.header.map((_, i) => r[i] == null ? '' : r[i])), 'compact'));
    return [overview, columns, preview];
  }

  function renderImage(e) {
    const i = e.image;
    if (i.error) return V.card('Image', V.alert('warn', 'Image not decoded.', i.error));
    return V.card('Image',
      V.stats([
        ['Dimensions', `${i.width} × ${i.height} px`], ['Megapixels', mp(i.megapixels)],
        ['Aspect ratio', i.aspectRatio], ['Orientation', i.orientation],
        ['Transparency', i.hasTransparency == null ? '—' : i.hasTransparency ? 'Yes' : 'No'],
      ]),
      i.averageColor ? el('div', {}, el('h4', { class: 'sub', text: 'Average colour' }), V.swatches([{ hex: i.averageColor }])) : null,
      i.palette && i.palette.length ? el('div', {}, el('h4', { class: 'sub', text: 'Dominant palette (click to copy)' }), V.swatches(i.palette)) : null,
      i.paletteError ? V.note(i.paletteError) : null);
  }

  function renderExif(e) {
    const x = e.exif;
    return V.card('Photo metadata (EXIF)',
      x.gps ? V.alert('warn', 'Location included.', 'This photo records where it was taken. Anyone you send it to can see it.') : null,
      V.stats([
        ['Camera', x.camera], ['Lens', x.lens], ['Date taken', x.dateTaken],
        ['Exposure', x.exposure], ['Aperture', x.aperture], ['ISO', x.iso],
        ['Focal length', x.focalLength], ['Flash', x.flash], ['Orientation', x.orientation],
        ['Software', x.software], x.artist ? ['Artist', x.artist] : null, x.copyright ? ['Copyright', x.copyright] : null,
        x.gps ? ['GPS position', `${x.gps.latitude}, ${x.gps.longitude}`, { mono: true }] : null,
        x.gps && x.gps.altitude ? ['Altitude', x.gps.altitude] : null,
      ].filter((p) => p && p[1] != null)));  // only show fields the photo actually has
  }

  function renderZip(e) {
    const z = e.zip, n = BS.formatNumber;
    if (z.error) return V.card('Archive contents', V.alert('warn', 'Could not list contents.', z.error));
    const SHOW = 200;
    const files = z.entries.filter((x) => !x.isDir);
    return V.card('Archive contents',
      z.unsafePaths ? V.alert('danger', 'Unsafe paths.', `${plural(z.unsafePaths, "entry tries", "entries try")} to escape the extract folder ("zip slip"). Do not extract this with old tools.`) : null,
      z.ratio > 100 ? V.alert('warn', 'Possible zip bomb.', `Content expands ${z.ratio}× when unpacked.`) : null,
      V.stats([
        ['Files', n(z.files)], ['Folders', n(z.folders)],
        ['Unpacked size', BS.formatBytes(z.totalSize)], ['Packed size', BS.formatBytes(z.totalCompressed)],
        ['Compression ratio', z.ratio ? z.ratio + '×' : '—'], ['Password-protected', n(z.encryptedEntries)],
      ]),
      files.length ? V.table(['Path', 'Size', 'Packed', 'Method', 'Modified'],
        files.slice(0, SHOW).map((x) => [x.name + (x.encrypted ? ' 🔒' : ''), BS.formatBytes(x.size), BS.formatBytes(x.compressed), x.method, x.modified]),
        'compact') : null,
      files.length > SHOW || z.totalEntries > z.listed ? V.note(`Showing the first ${Math.min(SHOW, files.length)} files of ${n(z.totalEntries)} entries.`) : null);
  }

  function renderContent(e) {
    const parts = [];
    if (e.textSkipped) parts.push(V.alert('warn', 'Text analysis skipped.', `The file is larger than ${BS.formatBytes(LIMITS.maxTextBytes)}.`));
    if (e.json) parts.push(renderJSON(e));
    if (e.csv) parts.push(...renderCSV(e));
    if (e.zip) parts.push(renderZip(e));
    if (e.image) parts.push(renderImage(e));
    if (e.exif) parts.push(renderExif(e));
    if (e.textStats) parts.push(renderText(e));
    if (!parts.length) {
      parts.push(V.card('Content', el('p', { class: 'muted', text: `ByteSage has no content reader for ${e.detected.name}. The Bytes tab shows its raw structure.` })));
    }
    return el('div', { class: 'stack' }, parts);
  }

  function renderBytes(e) {
    const b = e.bytes, mc = b.mostCommon;
    const mcChar = mc.value >= 32 && mc.value < 127 ? ` '${String.fromCharCode(mc.value)}'` : '';
    const shown = Math.min(state.hexLen, e.head.length);
    const more = shown < e.head.length
      ? el('button', { class: 'btn small', type: 'button', text: 'Show more', onclick: () => { state.hexLen = Math.min(state.hexLen * 2, LIMITS.headBytes); renderPanel(); } })
      : null;
    return el('div', { class: 'stack' },
      V.card('Entropy', V.entropy(b.entropy, b.label, b.kind),
        V.note('Entropy measures how unpredictable the bytes are. Plain text sits around 4–5. Compressed or encrypted data gets close to 8.')),
      V.card('Byte statistics', V.stats([
        ['Distinct byte values', `${b.distinct} / 256`],
        ['Printable bytes', (b.printableRatio * 100).toFixed(1) + '%'],
        ['Null bytes (0x00)', b.nulls.toLocaleString()],
        ['Most common byte', e.file.size ? `0x${mc.value.toString(16).padStart(2, '0').toUpperCase()}${mcChar} × ${mc.count.toLocaleString()}` : '—', { mono: true }],
      ])),
      V.card('Byte histogram', V.histogram(b.hist)),
      V.card('Hex view', V.hex(e.head, state.hexLen),
        el('div', { class: 'row-actions' },
          el('span', { class: 'muted small', text: `Showing ${shown.toLocaleString()} of ${e.file.size.toLocaleString()} bytes` }), more)));
  }

  function renderPreview(e) {
    const d = e.detected, ext = BS.extOf(e.file.name);
    let content;
    if (d.category === 'image') {
      content = el('div', { class: 'preview-media' }, el('img', {
        src: e.url, alt: 'Preview of ' + e.file.name,
        onerror: (ev) => ev.target.replaceWith(V.alert('warn', 'No preview.', 'Your browser cannot display this image format.')),
      }));
    } else if (d.mime === 'application/pdf') {
      content = el('iframe', { class: 'preview-frame', src: e.url, title: 'PDF preview' });
    } else if (d.category === 'video' || ext === 'ogv') {
      content = el('div', { class: 'preview-media' }, el('video', { src: e.url, controls: true, preload: 'metadata' }));
    } else if (d.category === 'audio') {
      content = el('audio', { src: e.url, controls: true, preload: 'metadata', class: 'preview-audio' });
    } else if (e.previewText != null) {
      content = el('div', {},
        el('pre', { class: 'code-block preview-text', text: e.previewText || '(empty file)' }),
        e.previewTruncated ? V.note(`Showing the first ${BS.formatBytes(LIMITS.previewTextChars)} characters.`) : null);
    } else {
      content = el('p', { class: 'muted', text: `No preview for ${d.name}. Try the Bytes tab to look at the raw data.` });
    }
    return V.card('Preview', content);
  }

  function renderExport(e) {
    const report = BS.buildReport(e);
    const md = BS.toMarkdown(report);
    const base = e.file.name.replace(/\.[^.]+$/, '') || 'file';
    return el('div', { class: 'stack' },
      V.card('Export report',
        el('p', { class: 'muted', text: 'Save everything ByteSage found about this file. The report holds statistics and hashes only, never the file\'s contents.' }),
        el('div', { class: 'row-actions' },
          el('button', { class: 'btn primary', type: 'button', text: '⬇ JSON report', onclick: () => BS.download(`${base}.bytesage.json`, JSON.stringify(report, null, 2), 'application/json') }),
          el('button', { class: 'btn', type: 'button', text: '⬇ Markdown report', onclick: () => BS.download(`${base}.bytesage.md`, md, 'text/markdown') }),
          el('button', { class: 'btn', type: 'button', text: '📋 Copy summary', onclick: () => BS.copy(BS.toSummary(report), 'Summary copied') }))),
      V.card('Markdown preview', el('pre', { class: 'code-block', text: md })));
  }

  /* ------------------------------------------------------------ compare */
  function renderCompare() {
    const done = state.files.filter((f) => f.status === 'done');
    if (done.length < 2) {
      return V.card('Compare two files', el('p', { class: 'muted', text: 'Add at least two files, then pick any pair to compare their size, type, hashes and (for text) every line.' }));
    }
    if (!done.some((f) => f.id === state.cmpA)) state.cmpA = done[0].id;
    if (!done.some((f) => f.id === state.cmpB) || state.cmpB === state.cmpA) state.cmpB = done.find((f) => f.id !== state.cmpA).id;
    const a = done.find((f) => f.id === state.cmpA), b = done.find((f) => f.id === state.cmpB);

    const picker = (key, label) => {
      const sel = el('select', {
        class: 'input', 'aria-label': label,
        onchange: () => { state[key] = +sel.value; state.diff = null; renderPanel(); },
      }, done.map((f) => el('option', { value: f.id, selected: f.id === state[key] }, f.path)));
      return el('label', { class: 'field' }, el('span', { class: 'small muted', text: label }), sel);
    };

    const identical = a.hashes.sha256 === b.hashes.sha256;
    const cell = (va, vb, mono) => {
      const differ = va !== vb;
      const cls = (mono ? 'mono ' : '') + (differ ? 'cell-diff' : 'cell-same');
      return [el('span', { class: cls, text: va }), el('span', { class: cls, text: vb })];
    };
    const rows = [
      ['Name', ...cell(a.path, b.path)],
      ['Size', ...cell(BS.formatBytes(a.file.size), BS.formatBytes(b.file.size))],
      ['Exact bytes', ...cell(a.file.size.toLocaleString(), b.file.size.toLocaleString())],
      ['Detected type', ...cell(a.detected.name, b.detected.name)],
      ['Entropy', ...cell(a.bytes.entropy.toFixed(3), b.bytes.entropy.toFixed(3))],
      ['Last modified', ...cell(new Date(a.file.lastModified).toLocaleString(), new Date(b.file.lastModified).toLocaleString())],
      ['SHA-256', ...cell(a.hashes.sha256, b.hashes.sha256, true)],
    ];

    let diffSection;
    const key = `${a.id}-${b.id}`;
    if (identical) {
      diffSection = V.note('The files are identical, so there are no line differences.');
    } else if (!a.detected.isText || !b.detected.isText) {
      diffSection = V.note('Line-by-line differences are available when both files are text.');
    } else if (state.diff && state.diff.key === key) {
      const s = state.diff;
      diffSection = el('div', {},
        el('div', { class: 'diff-summary' }, V.badge(`+${s.added} added`, 'ok'), V.badge(`−${s.removed} removed`, 'danger'), s.note ? el('span', { class: 'muted small', text: s.note }) : null),
        V.diff(s.ops));
    } else {
      diffSection = el('button', { class: 'btn primary', type: 'button', text: 'Show line differences', onclick: () => runDiff(a, b, key) });
    }

    return el('div', { class: 'stack' },
      V.card('Compare two files', el('div', { class: 'compare-pickers' }, picker('cmpA', 'File A'), picker('cmpB', 'File B')),
        identical ? V.alert('ok', 'Identical.', 'Both files have exactly the same bytes.') : V.alert('info', 'Different.', 'The files do not have the same content.')),
      V.card('Side by side', V.table(['', 'File A', 'File B'], rows, 'compare-table')),
      V.card('Line differences', diffSection));
  }

  async function runDiff(a, b, key) {
    const MAX_BYTES = 5 * 1024 * 1024, MAX_LINES = 2000;
    if (a.file.size > MAX_BYTES || b.file.size > MAX_BYTES) {
      state.diff = { key, ops: [], added: 0, removed: 0, note: 'Files over 5 MB are too large to diff in the browser.' };
      return renderPanel();
    }
    const read = async (f) => BS.decodeText(new Uint8Array(await f.file.arrayBuffer())).text.split(/\r\n|\r|\n/);
    let [la, lb] = await Promise.all([read(a), read(b)]);
    let note = '';
    if (la.length > MAX_LINES || lb.length > MAX_LINES) {
      note = `Only the first ${MAX_LINES.toLocaleString()} lines of each file are compared.`;
      la = la.slice(0, MAX_LINES);
      lb = lb.slice(0, MAX_LINES);
    }
    const ops = BS.diffLines(la, lb);
    state.diff = {
      key, ops, note,
      added: ops.filter((o) => o.t === '+').length,
      removed: ops.filter((o) => o.t === '-').length,
    };
    if (state.view === 'compare') renderPanel();
  }

  /* ------------------------------------------------------------ history */
  function renderHistory() {
    const list = BS.storage.get(HISTORY_KEY, []);
    if (!list.length) {
      return V.card('History', el('p', { class: 'muted', text: 'Files you analyse are listed here (name, size and SHA-256 only, stored in this browser).' }));
    }
    return V.card('History',
      el('div', { class: 'row-actions' },
        el('span', { class: 'muted small', text: `Last ${list.length} file${list.length > 1 ? 's' : ''}. Stored only in this browser. Click a hash to copy it.` }),
        el('button', { class: 'btn small', type: 'button', text: 'Clear history', onclick: () => { BS.storage.remove(HISTORY_KEY); renderPanel(); } })),
      V.table(['File', 'Type', 'Size', 'SHA-256', 'When'], list.map((h) => [
        h.name, h.type, BS.formatBytes(h.size),
        el('button', { class: 'hash-chip mono', type: 'button', title: 'Copy full SHA-256', text: h.sha256.slice(0, 16) + '…', onclick: () => BS.copy(h.sha256, 'SHA-256 copied') }),
        new Date(h.date).toLocaleString(),
      ])));
  }

  renderAll();
})();
