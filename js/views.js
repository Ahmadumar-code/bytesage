/* ByteSage — reusable view builders (cards, stats, tables, hex, histogram, JSON tree, diff). */
(function () {
  'use strict';
  const { el } = BS;
  const V = (BS.views = {});

  V.card = (title, ...children) =>
    el('section', { class: 'card' }, title ? el('h3', { class: 'card-title', text: title }) : null, ...children);

  V.stats = (pairs) =>
    el('div', { class: 'stats' },
      pairs.filter(Boolean).map(([label, value, opts = {}]) =>
        el('div', { class: 'stat' + (opts.mono ? ' mono' : '') },
          el('span', { class: 'stat-label', text: label }),
          el('span', { class: 'stat-value' }, value == null || value === '' ? '—' : value))));

  V.badge = (text, kind = '') => el('span', { class: 'badge ' + kind, text });

  V.alert = (kind, title, body) =>
    el('div', { class: 'alert ' + kind, role: kind === 'warn' || kind === 'danger' ? 'alert' : null },
      el('strong', { text: title }), body ? el('span', { text: ' ' + body }) : null);

  V.note = (text) => el('p', { class: 'muted small', text });

  V.table = (headers, rows, className = '') =>
    el('div', { class: 'table-wrap' },
      el('table', { class: className },
        el('thead', {}, el('tr', {}, headers.map((h) => el('th', { text: h })))),
        el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c) => el('td', {}, c == null ? '' : c)))))));

  V.hex = (bytes, len) => {
    const n = Math.min(len, bytes.length);
    const lines = [];
    for (let off = 0; off < n; off += 16) {
      const end = Math.min(off + 16, n);
      let hex = '', ascii = '';
      for (let i = 0; i < 16; i++) {
        const p = off + i;
        if (p < end) {
          const c = bytes[p];
          hex += c.toString(16).padStart(2, '0') + ' ';
          ascii += c >= 32 && c < 127 ? String.fromCharCode(c) : '.';
        } else hex += '   ';
        if (i === 7) hex += ' ';
      }
      lines.push(off.toString(16).padStart(8, '0') + '  ' + hex + ' │' + ascii + '│');
    }
    return el('pre', { class: 'hex', text: lines.join('\n') || '(empty file)' });
  };

  V.histogram = (hist) => {
    const css = getComputedStyle(document.documentElement);
    const color = (name) => css.getPropertyValue(name).trim();
    const colors = { ctrl: color('--c-ctrl'), print: color('--c-print'), high: color('--c-high') };
    const canvas = el('canvas', { class: 'histogram', width: 1024, height: 200, role: 'img', 'aria-label': 'Byte frequency histogram' });
    const ctx = canvas.getContext('2d');
    const max = Math.max(1, ...hist);
    const barW = canvas.width / 256;
    for (let i = 0; i < 256; i++) {
      if (!hist[i]) continue;
      const h = Math.max(2, Math.sqrt(hist[i] / max) * (canvas.height - 6));
      ctx.fillStyle = i < 32 || i === 127 ? colors.ctrl : i < 127 ? colors.print : colors.high;
      ctx.fillRect(i * barW, canvas.height - h, Math.max(1, barW - 1), h);
    }
    const readout = el('span', { class: 'mono small', text: 'Hover the chart to inspect a byte value.' });
    canvas.addEventListener('mousemove', (ev) => {
      const rect = canvas.getBoundingClientRect();
      const v = Math.min(255, Math.max(0, Math.floor(((ev.clientX - rect.left) / rect.width) * 256)));
      const ch = v >= 32 && v < 127 ? ` '${String.fromCharCode(v)}'` : '';
      readout.textContent = `0x${v.toString(16).padStart(2, '0').toUpperCase()} (${v})${ch} — ${hist[v].toLocaleString()} times`;
    });
    const key = (cls, label) => el('span', { class: 'legend-item' }, el('i', { class: 'swatch-dot ' + cls }), label);
    return el('div', { class: 'histogram-wrap' },
      canvas,
      el('div', { class: 'axis mono small' }, el('span', { text: '0x00' }), el('span', { text: '0x7F' }), el('span', { text: '0xFF' })),
      el('div', { class: 'legend small' }, key('ctrl', 'Control bytes'), key('print', 'Printable ASCII'), key('high', 'High bytes (128–255)')),
      readout);
  };

  V.entropy = (entropy, label, kind) =>
    el('div', { class: 'entropy' },
      el('div', { class: 'entropy-head' },
        el('span', { class: 'entropy-value mono', text: entropy.toFixed(3) }),
        el('span', { class: 'muted', text: '/ 8 bits per byte' }),
        V.badge(label, 'entropy-' + kind)),
      el('div', { class: 'meter', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '8', 'aria-valuenow': entropy.toFixed(2), 'aria-label': 'Entropy' },
        el('div', { class: 'meter-cover', style: { width: (1 - entropy / 8) * 100 + '%' } })),
      el('div', { class: 'meter-scale small muted' },
        el('span', { text: 'repetitive' }), el('span', { text: 'text' }), el('span', { text: 'binary' }), el('span', { text: 'compressed / encrypted' })));

  V.bars = (items) => {
    const max = Math.max(1, ...items.map((i) => i[1]));
    return el('div', { class: 'bars' },
      items.map(([label, count]) =>
        el('div', { class: 'bar-row' },
          el('span', { class: 'bar-label', text: label }),
          el('span', { class: 'bar-track' }, el('span', { class: 'bar-fill', style: { width: (count / max) * 100 + '%' } })),
          el('span', { class: 'bar-count mono', text: count.toLocaleString() }))));
  };

  V.swatches = (palette) =>
    el('div', { class: 'swatches' },
      palette.map((p) =>
        el('button', { class: 'swatch', type: 'button', title: 'Copy ' + p.hex, onclick: () => BS.copy(p.hex, p.hex + ' copied') },
          el('span', { class: 'swatch-color', style: { background: p.hex } }),
          el('span', { class: 'mono small', text: p.hex }),
          p.percent != null ? el('span', { class: 'muted small', text: p.percent + '%' }) : null)));

  /* Collapsible JSON tree; children are built only when a node is opened. */
  V.jsonTree = (value) => {
    const LIMIT = 200;
    function node(label, v, open) {
      const t = BS.typeOf(v);
      const keyEl = label != null ? el('span', { class: 'jt-key', text: label + ': ' }) : null;
      if (t !== 'object' && t !== 'array') {
        return el('div', { class: 'jt-leaf' }, keyEl,
          el('span', { class: 'jt-' + t, text: t === 'string' ? JSON.stringify(v) : String(v) }));
      }
      const size = t === 'array' ? v.length : Object.keys(v).length;
      const det = el('details', { class: 'jt-node' },
        el('summary', {}, keyEl,
          el('span', { class: 'jt-brace', text: t === 'array' ? '[…]' : '{…}' }),
          el('span', { class: 'muted small', text: ` ${size} ${t === 'array' ? 'item' : 'key'}${size === 1 ? '' : 's'}` })));
      let filled = false;
      const fill = () => {
        if (filled) return;
        filled = true;
        const box = el('div', { class: 'jt-children' });
        const entries = t === 'array' ? v.map((x, i) => [String(i), x]) : Object.entries(v).map(([k, x]) => [JSON.stringify(k), x]);
        entries.slice(0, LIMIT).forEach(([k, x]) => box.append(node(k, x, false)));
        if (entries.length > LIMIT) box.append(el('div', { class: 'muted small', text: `… ${entries.length - LIMIT} more not shown` }));
        det.append(box);
      };
      det.addEventListener('toggle', () => { if (det.open) fill(); });
      if (open) { det.open = true; fill(); }
      return det;
    }
    return el('div', { class: 'json-tree mono' }, node(null, value, true));
  };

  /* Unified diff view; long unchanged stretches collapse to a single line. */
  V.diff = (ops) => {
    const CONTEXT = 3;
    const keep = new Uint8Array(ops.length);
    ops.forEach((o, i) => {
      if (o.t === '=') return;
      for (let k = Math.max(0, i - CONTEXT); k <= Math.min(ops.length - 1, i + CONTEXT); k++) keep[k] = 1;
    });
    const out = el('div', { class: 'diff mono' });
    let skipped = 0;
    const flush = () => {
      if (!skipped) return;
      out.append(el('div', { class: 'diff-skip', text: `⋯ ${skipped.toLocaleString()} unchanged line${skipped > 1 ? 's' : ''}` }));
      skipped = 0;
    };
    const cls = { '=': 'same', '+': 'add', '-': 'del' };
    ops.forEach((o, i) => {
      if (!keep[i]) { skipped++; return; }
      flush();
      out.append(el('div', { class: 'diff-line ' + cls[o.t] },
        el('span', { class: 'ln', text: o.a != null ? o.a : '' }),
        el('span', { class: 'ln', text: o.b != null ? o.b : '' }),
        el('span', { class: 'sign', text: o.t === '=' ? ' ' : o.t }),
        el('span', { class: 'code', text: o.text })));
    });
    flush();
    return out;
  };
})();
