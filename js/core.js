/* ByteSage — core helpers: formatting, reading, hashing, DOM building, clipboard, storage. */
(function () {
  'use strict';
  const BS = (window.BS = window.BS || {});

  BS.LIMITS = {
    maxBytes: 500 * 1024 * 1024,      // hashing + byte analysis
    maxTextBytes: 20 * 1024 * 1024,   // text / JSON / CSV analysis
    previewTextChars: 200 * 1024,     // text shown in the Preview tab
    headBytes: 64 * 1024,             // bytes kept for the hex viewer
  };

  BS.formatBytes = function (n) {
    if (!Number.isFinite(n)) return '—';
    if (n < 1024) return n + ' B';
    const units = ['KB', 'MB', 'GB', 'TB'];
    let v = n, i = -1;
    do { v /= 1024; i++; } while (v >= 1024 && i < units.length - 1);
    return v.toFixed(v < 10 ? 2 : 1) + ' ' + units[i];
  };

  BS.formatNumber = function (n, digits = 2) {
    if (n == null || !Number.isFinite(n)) return '—';
    return n.toLocaleString(undefined, { maximumFractionDigits: digits });
  };

  BS.extOf = function (name) {
    const i = name.lastIndexOf('.');
    return i > 0 ? name.slice(i + 1).toLowerCase() : '';
  };

  BS.toHex = function (buffer) {
    return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');
  };

  BS.hashAll = async function (buffer) {
    if (!window.crypto || !crypto.subtle) {
      throw new Error('Web Crypto is not available here. Open ByteSage in Chrome, Edge or Firefox.');
    }
    const algos = [['sha1', 'SHA-1'], ['sha256', 'SHA-256'], ['sha384', 'SHA-384'], ['sha512', 'SHA-512']];
    const out = {};
    for (const [key, algo] of algos) out[key] = BS.toHex(await crypto.subtle.digest(algo, buffer));
    return out;
  };

  /** Decode bytes to text and report which encoding was used. */
  BS.decodeText = function (bytes) {
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'UTF-8 (with BOM)' };
    }
    if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
      return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'UTF-16 LE (BOM)' };
    }
    if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
      return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'UTF-16 BE (BOM)' };
    }
    let ascii = true;
    for (let i = 0; i < bytes.length; i++) if (bytes[i] > 127) { ascii = false; break; }
    if (ascii) return { text: new TextDecoder('utf-8').decode(bytes), encoding: 'ASCII' };
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8' };
    } catch (_) {
      return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'Windows-1252 (best guess)' };
    }
  };

  /**
   * Tiny DOM builder. Strings become text nodes (never HTML), so file content can't inject markup.
   * el('div', {class: 'x', onclick: fn}, 'text', childNode, [more, children])
   */
  BS.el = function (tag, attrs, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
        else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
        else node.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      node.append(c instanceof Node ? c : String(c));
    }
    return node;
  };

  let toastTimer = null;
  BS.toast = function (message) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = message;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
  };

  BS.copy = async function (text, message = 'Copied') {
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.append(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (_) { /* ignore */ }
      ta.remove();
    }
    BS.toast(message);
  };

  BS.storage = {
    get(key, fallback = null) {
      try {
        const v = localStorage.getItem(key);
        return v == null ? fallback : JSON.parse(v);
      } catch (_) { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* private mode etc. */ }
    },
    remove(key) {
      try { localStorage.removeItem(key); } catch (_) { /* ignore */ }
    },
  };
})();
