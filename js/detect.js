/* ByteSage — true file-type detection from "magic bytes", plus extension mismatch checks. */
(function () {
  'use strict';
  const BS = window.BS;
  const s = (str) => Array.from(str, (c) => c.charCodeAt(0));

  // Each signature: bytes that must appear at given offsets. `weak` ones are short and only
  // trusted when the file does NOT look like text.
  const SIGS = [
    { name: 'PNG image', mime: 'image/png', ext: ['png', 'apng'], cat: 'image', parts: [[0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]]] },
    { name: 'JPEG image', mime: 'image/jpeg', ext: ['jpg', 'jpeg', 'jpe', 'jfif'], cat: 'image', parts: [[0, [0xff, 0xd8, 0xff]]] },
    { name: 'GIF image', mime: 'image/gif', ext: ['gif'], cat: 'image', parts: [[0, s('GIF8')]] },
    { name: 'WebP image', mime: 'image/webp', ext: ['webp'], cat: 'image', parts: [[0, s('RIFF')], [8, s('WEBP')]] },
    { name: 'WAV audio', mime: 'audio/wav', ext: ['wav'], cat: 'audio', parts: [[0, s('RIFF')], [8, s('WAVE')]] },
    { name: 'AVI video', mime: 'video/x-msvideo', ext: ['avi'], cat: 'video', parts: [[0, s('RIFF')], [8, s('AVI ')]] },
    { name: 'Icon image', mime: 'image/x-icon', ext: ['ico', 'cur'], cat: 'image', parts: [[0, [0x00, 0x00, 0x01, 0x00]]] },
    { name: 'TIFF image', mime: 'image/tiff', ext: ['tif', 'tiff', 'dng', 'nef', 'arw'], cat: 'image', parts: [[0, [0x49, 0x49, 0x2a, 0x00]]] },
    { name: 'TIFF image', mime: 'image/tiff', ext: ['tif', 'tiff'], cat: 'image', parts: [[0, [0x4d, 0x4d, 0x00, 0x2a]]] },
    { name: 'Photoshop document', mime: 'image/vnd.adobe.photoshop', ext: ['psd'], cat: 'image', parts: [[0, s('8BPS')]] },
    { name: 'PDF document', mime: 'application/pdf', ext: ['pdf', 'ai'], cat: 'document', parts: [[0, s('%PDF')]] },
    { name: 'RTF document', mime: 'application/rtf', ext: ['rtf'], cat: 'document', parts: [[0, s('{\\rtf')]] },
    { name: 'Legacy Office file (OLE)', mime: 'application/x-ole-storage', ext: ['doc', 'xls', 'ppt', 'msi', 'msg', 'vsd', 'pub'], cat: 'document', parts: [[0, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]]] },
    { name: 'ZIP archive', mime: 'application/zip', ext: ['zip'], cat: 'archive', zip: true, parts: [[0, [0x50, 0x4b, 0x03, 0x04]]] },
    { name: 'ZIP archive (empty)', mime: 'application/zip', ext: ['zip'], cat: 'archive', parts: [[0, [0x50, 0x4b, 0x05, 0x06]]] },
    { name: 'RAR archive', mime: 'application/vnd.rar', ext: ['rar'], cat: 'archive', parts: [[0, s('Rar!\x1a\x07')]] },
    { name: '7-Zip archive', mime: 'application/x-7z-compressed', ext: ['7z'], cat: 'archive', parts: [[0, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]]] },
    { name: 'GZIP archive', mime: 'application/gzip', ext: ['gz', 'tgz'], cat: 'archive', parts: [[0, [0x1f, 0x8b, 0x08]]] },
    { name: 'BZIP2 archive', mime: 'application/x-bzip2', ext: ['bz2', 'tbz2'], cat: 'archive', weak: true, parts: [[0, s('BZh')]] },
    { name: 'XZ archive', mime: 'application/x-xz', ext: ['xz', 'txz'], cat: 'archive', parts: [[0, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0x00]]] },
    { name: 'Zstandard archive', mime: 'application/zstd', ext: ['zst'], cat: 'archive', parts: [[0, [0x28, 0xb5, 0x2f, 0xfd]]] },
    { name: 'TAR archive', mime: 'application/x-tar', ext: ['tar'], cat: 'archive', parts: [[257, s('ustar')]] },
    { name: 'MP3 audio', mime: 'audio/mpeg', ext: ['mp3'], cat: 'audio', parts: [[0, s('ID3')]] },
    { name: 'MP3 audio', mime: 'audio/mpeg', ext: ['mp3'], cat: 'audio', parts: [[0, [0xff, 0xfb]]] },
    { name: 'MP3 audio', mime: 'audio/mpeg', ext: ['mp3'], cat: 'audio', parts: [[0, [0xff, 0xf3]]] },
    { name: 'MP3 audio', mime: 'audio/mpeg', ext: ['mp3'], cat: 'audio', parts: [[0, [0xff, 0xf2]]] },
    { name: 'FLAC audio', mime: 'audio/flac', ext: ['flac'], cat: 'audio', parts: [[0, s('fLaC')]] },
    { name: 'OGG media', mime: 'audio/ogg', ext: ['ogg', 'oga', 'ogv', 'opus'], cat: 'audio', parts: [[0, s('OggS')]] },
    { name: 'MIDI audio', mime: 'audio/midi', ext: ['mid', 'midi'], cat: 'audio', parts: [[0, s('MThd')]] },
    { name: 'Matroska / WebM video', mime: 'video/webm', ext: ['mkv', 'webm', 'mka', 'mk3d'], cat: 'video', parts: [[0, [0x1a, 0x45, 0xdf, 0xa3]]] },
    { name: 'ELF executable', mime: 'application/x-elf', ext: ['so', 'elf', 'o', 'bin', 'out', 'axf'], cat: 'executable', parts: [[0, [0x7f, 0x45, 0x4c, 0x46]]] },
    { name: 'Mach-O binary', mime: 'application/x-mach-binary', ext: ['dylib', 'bundle'], cat: 'executable', parts: [[0, [0xcf, 0xfa, 0xed, 0xfe]]] },
    { name: 'Java class file', mime: 'application/java-vm', ext: ['class'], cat: 'executable', parts: [[0, [0xca, 0xfe, 0xba, 0xbe]]] },
    { name: 'WebAssembly module', mime: 'application/wasm', ext: ['wasm'], cat: 'executable', parts: [[0, [0x00, 0x61, 0x73, 0x6d]]] },
    { name: 'SQLite database', mime: 'application/vnd.sqlite3', ext: ['sqlite', 'sqlite3', 'db', 'db3'], cat: 'database', parts: [[0, s('SQLite format 3\0')]] },
    { name: 'WOFF font', mime: 'font/woff', ext: ['woff'], cat: 'font', parts: [[0, s('wOFF')]] },
    { name: 'WOFF2 font', mime: 'font/woff2', ext: ['woff2'], cat: 'font', parts: [[0, s('wOF2')]] },
    { name: 'OpenType font', mime: 'font/otf', ext: ['otf'], cat: 'font', parts: [[0, s('OTTO')]] },
    { name: 'TrueType font', mime: 'font/ttf', ext: ['ttf', 'ttc'], cat: 'font', parts: [[0, [0x00, 0x01, 0x00, 0x00, 0x00]]] },
    { name: 'Windows executable', mime: 'application/vnd.microsoft.portable-executable', ext: ['exe', 'dll', 'sys', 'scr', 'ocx', 'cpl', 'efi', 'com', 'drv', 'mui'], cat: 'executable', weak: true, parts: [[0, s('MZ')]] },
    { name: 'BMP image', mime: 'image/bmp', ext: ['bmp', 'dib'], cat: 'image', weak: true, parts: [[0, s('BM')]] },
  ];

  // Text formats recognised by extension: [name, mime, category, subtype]
  const TEXT_TYPES = {
    txt: ['Plain text', 'text/plain'], text: ['Plain text', 'text/plain'], log: ['Log file', 'text/plain'],
    md: ['Markdown', 'text/markdown'], markdown: ['Markdown', 'text/markdown'], rst: ['reStructuredText', 'text/x-rst'],
    csv: ['CSV data', 'text/csv', 'data', 'csv'], tsv: ['TSV data', 'text/tab-separated-values', 'data', 'csv'],
    json: ['JSON data', 'application/json', 'data', 'json'], geojson: ['GeoJSON data', 'application/geo+json', 'data', 'json'],
    webmanifest: ['Web manifest (JSON)', 'application/manifest+json', 'data', 'json'], ipynb: ['Jupyter notebook (JSON)', 'application/x-ipynb+json', 'data', 'json'],
    xml: ['XML document', 'application/xml', 'data'], svg: ['SVG image', 'image/svg+xml', 'image'],
    yaml: ['YAML data', 'application/yaml', 'data'], yml: ['YAML data', 'application/yaml', 'data'], toml: ['TOML config', 'application/toml', 'data'],
    ini: ['INI config', 'text/plain'], cfg: ['Config file', 'text/plain'], conf: ['Config file', 'text/plain'], env: ['Environment file', 'text/plain'],
    html: ['HTML document', 'text/html'], htm: ['HTML document', 'text/html'], css: ['CSS stylesheet', 'text/css'],
    js: ['JavaScript source', 'text/javascript'], mjs: ['JavaScript module', 'text/javascript'], cjs: ['JavaScript source', 'text/javascript'],
    ts: ['TypeScript source', 'text/typescript'], tsx: ['TypeScript JSX source', 'text/typescript'], jsx: ['JavaScript JSX source', 'text/javascript'],
    py: ['Python source', 'text/x-python'], ipy: ['Python source', 'text/x-python'], java: ['Java source', 'text/x-java'],
    c: ['C source', 'text/x-c'], h: ['C header', 'text/x-c'], cpp: ['C++ source', 'text/x-c++'], hpp: ['C++ header', 'text/x-c++'],
    cs: ['C# source', 'text/x-csharp'], go: ['Go source', 'text/x-go'], rs: ['Rust source', 'text/x-rust'], rb: ['Ruby source', 'text/x-ruby'],
    php: ['PHP source', 'application/x-php'], swift: ['Swift source', 'text/x-swift'], kt: ['Kotlin source', 'text/x-kotlin'],
    sh: ['Shell script', 'application/x-sh'], bash: ['Shell script', 'application/x-sh'], ps1: ['PowerShell script', 'text/plain'],
    bat: ['Batch script', 'text/plain'], cmd: ['Batch script', 'text/plain'], sql: ['SQL script', 'application/sql'],
    vue: ['Vue component', 'text/plain'], svelte: ['Svelte component', 'text/plain'], tex: ['LaTeX source', 'application/x-tex'],
    srt: ['Subtitles (SRT)', 'application/x-subrip'], vtt: ['Subtitles (WebVTT)', 'text/vtt'], gitignore: ['Git ignore rules', 'text/plain'],
  };

  // Every extension that implies binary content (used to catch "binary name, text content").
  const BINARY_EXTS = new Set(SIGS.flatMap((sig) => sig.ext).concat(
    ['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'epub', 'apk', 'jar', 'heic', 'heif', 'avif', 'mp4', 'm4a', 'mov', '3gp']
  ));

  function matchAt(bytes, offset, sig) {
    if (bytes.length < offset + sig.length) return false;
    for (let i = 0; i < sig.length; i++) if (bytes[offset + i] !== sig[i]) return false;
    return true;
  }

  function latin1(bytes) {
    return new TextDecoder('windows-1252').decode(bytes);
  }

  BS.looksLikeText = function (bytes) {
    if (bytes.length === 0) return true;
    if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) return true;
    const n = Math.min(bytes.length, 8192);
    let control = 0;
    for (let i = 0; i < n; i++) {
      const c = bytes[i];
      if (c === 0) return false;
      if (c < 7 || (c > 13 && c < 32 && c !== 27)) control++;
    }
    return control / n < 0.05;
  };

  // MP4 family: "ftyp" at offset 4, then a 4-letter brand.
  function detectFtyp(bytes) {
    if (!matchAt(bytes, 4, s('ftyp')) || bytes.length < 12) return null;
    const brand = String.fromCharCode(...bytes.subarray(8, 12));
    if (brand === 'qt  ') return { name: 'QuickTime video', mime: 'video/quicktime', ext: ['mov', 'qt'], cat: 'video' };
    if (/^M4[AB]/.test(brand)) return { name: 'MPEG-4 audio', mime: 'audio/mp4', ext: ['m4a', 'm4b'], cat: 'audio' };
    if (['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return { name: 'HEIC image', mime: 'image/heic', ext: ['heic', 'heif'], cat: 'image' };
    if (brand === 'avif' || brand === 'avis') return { name: 'AVIF image', mime: 'image/avif', ext: ['avif'], cat: 'image' };
    if (brand.startsWith('3g')) return { name: '3GP video', mime: 'video/3gpp', ext: ['3gp', '3g2'], cat: 'video' };
    return { name: 'MP4 video', mime: 'video/mp4', ext: ['mp4', 'm4v', 'f4v', 'mp4v'], cat: 'video' };
  }

  // ZIP is a container — look at the file names inside to say what it really is.
  function refineZip(bytes) {
    const head = latin1(bytes.subarray(0, 8192));
    const tail = latin1(bytes.subarray(Math.max(0, bytes.length - 65536)));
    const has = (t) => head.includes(t) || tail.includes(t);
    if (head.includes('mimetypeapplication/epub+zip')) return { name: 'EPUB e-book', mime: 'application/epub+zip', ext: ['epub'], cat: 'document' };
    if (head.includes('mimetypeapplication/vnd.oasis.opendocument')) return { name: 'OpenDocument file', mime: 'application/vnd.oasis.opendocument', ext: ['odt', 'ods', 'odp', 'odg'], cat: 'document' };
    if (has('word/')) return { name: 'Word document (DOCX)', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: ['docx', 'docm', 'dotx'], cat: 'document' };
    if (has('xl/')) return { name: 'Excel workbook (XLSX)', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: ['xlsx', 'xlsm', 'xltx'], cat: 'document' };
    if (has('ppt/')) return { name: 'PowerPoint deck (PPTX)', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: ['pptx', 'pptm', 'potx'], cat: 'document' };
    if (has('AndroidManifest.xml')) return { name: 'Android app (APK)', mime: 'application/vnd.android.package-archive', ext: ['apk', 'aab'], cat: 'executable' };
    if (has('META-INF/MANIFEST.MF')) return { name: 'Java archive (JAR)', mime: 'application/java-archive', ext: ['jar', 'war', 'ear'], cat: 'executable' };
    return null;
  }

  function detectText(bytes, ext) {
    const known = TEXT_TYPES[ext];
    const sample = latin1(bytes.subarray(0, 4096)).replace(/^﻿|^ï»¿/, '').trimStart();
    const lower = sample.toLowerCase();
    let info;
    if (known) {
      info = { name: known[0], mime: known[1], cat: known[2] || 'text', subtype: known[3] || 'text' };
    } else if (sample.startsWith('{') || sample.startsWith('[')) {
      info = { name: 'JSON data', mime: 'application/json', cat: 'data', subtype: 'json' };
    } else if (lower.startsWith('<svg') || (lower.startsWith('<?xml') && lower.includes('<svg'))) {
      info = { name: 'SVG image', mime: 'image/svg+xml', cat: 'image', subtype: 'text' };
    } else if (lower.startsWith('<!doctype html') || lower.startsWith('<html')) {
      info = { name: 'HTML document', mime: 'text/html', cat: 'text', subtype: 'text' };
    } else if (lower.startsWith('<?xml')) {
      info = { name: 'XML document', mime: 'application/xml', cat: 'data', subtype: 'text' };
    } else if (sample.startsWith('#!')) {
      info = { name: 'Script', mime: 'text/plain', cat: 'text', subtype: 'text' };
    } else {
      info = { name: 'Plain text', mime: 'text/plain', cat: 'text', subtype: 'text' };
    }
    return info;
  }

  /**
   * Work out what a file really is.
   * Returns { name, mime, category, method, isText, subtype, expectedExt, mismatch, mismatchReason }
   */
  BS.detect = function (bytes, file) {
    const ext = BS.extOf(file.name);
    const isText = BS.looksLikeText(bytes);
    let sig = detectFtyp(bytes);

    if (!sig) {
      for (const candidate of SIGS) {
        if (candidate.weak && isText) continue;
        if (candidate.parts.every(([off, b]) => matchAt(bytes, off, b))) {
          sig = candidate;
          if (candidate.zip) {
            const refined = refineZip(bytes);
            sig = refined ? { ...refined, ext: refined.ext.concat('zip'), container: 'zip' } : { ...candidate, container: 'zip' };
          }
          break;
        }
      }
    }

    if (sig) {
      const mismatch = !!ext && !sig.ext.includes(ext);
      return {
        name: sig.name, mime: sig.mime, category: sig.cat, method: 'Magic-byte signature',
        isText: false, subtype: 'binary', expectedExt: sig.ext, mismatch, container: sig.container || null,
        mismatchReason: mismatch
          ? `The name ends in .${ext}, but the content is really a ${sig.name} (usually .${sig.ext[0]}).`
          : '',
      };
    }

    if (isText) {
      const t = detectText(bytes, ext);
      const mismatch = !!ext && BINARY_EXTS.has(ext);
      return {
        name: t.name, mime: t.mime, category: bytes.length === 0 ? 'empty' : t.cat,
        method: TEXT_TYPES[ext] ? 'Text content + extension' : 'Text content sniffing',
        isText: true, subtype: t.subtype, expectedExt: [], mismatch,
        mismatchReason: mismatch
          ? `The name ends in .${ext}, which is normally a binary format, but the content is plain text.`
          : '',
      };
    }

    const mismatch = !!ext && !!TEXT_TYPES[ext];
    return {
      name: 'Unknown binary data', mime: 'application/octet-stream', category: 'binary',
      method: 'No known signature', isText: false, subtype: 'binary', expectedExt: [], mismatch,
      mismatchReason: mismatch
        ? `The name ends in .${ext}, which should be text, but the content is binary.`
        : '',
    };
  };
})();
