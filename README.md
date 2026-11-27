<div align="center">

<img src="icons/icon.svg" width="88" alt="ByteSage logo">

# ByteSage

**Every file has a story. ByteSage reads it.**

A local file intelligence lab that runs entirely in your browser. Drop any file to learn what it *really* is, fingerprint it, look inside it, and export a report. Nothing is ever uploaded.

[![Tests](https://github.com/Ahmadumar-code/bytesage/actions/workflows/tests.yml/badge.svg)](https://github.com/Ahmadumar-code/bytesage/actions/workflows/tests.yml)
[![Live demo](https://img.shields.io/badge/live%20demo-online-2dd4bf)](https://Ahmadumar-code.github.io/bytesage/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![No dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)

**[Try it live →](https://Ahmadumar-code.github.io/bytesage/)**

<img src="docs/screenshots/overview.png" alt="ByteSage overview: a PNG disguised as a PDF is flagged" width="900">

</div>

## Why ByteSage?

- **Private by design.** Files are read by your browser and never leave your machine. It works offline too.
- **Catches lies.** It reads a file's *magic bytes*, so a PNG renamed to `report.pdf` gets flagged.
- **Zero setup.** Plain HTML, CSS and JavaScript. No build step, no frameworks, no dependencies.

## Features

| | |
| --- | --- |
| 🧬 **True type detection** | Recognises ~40 formats from their signatures, including DOCX, XLSX and PPTX inside ZIP. Warns when the extension doesn't match the content. |
| 🔑 **Fingerprints** | SHA-1, SHA-256, SHA-384 and SHA-512, with copy buttons and a *verify* box for checking downloads. |
| 📊 **Content insight** | **Text:** lines, words, encoding, line endings, top words. **JSON:** validation with exact line and column, plus a collapsible tree. **CSV:** auto-detected delimiter and per-column types and stats. |
| 🖼️ **Images & photos** | Dimensions, aspect ratio and colour palette. **EXIF:** camera, lens, exposure and date, plus a warning when GPS location is embedded. |
| 🗜️ **Archives** | Lists everything inside a ZIP without extracting it. Flags *zip slip* paths, possible zip bombs and password-protected entries. |
| 🌡️ **Bytes** | Shannon entropy meter, interactive byte histogram, hex + ASCII viewer. |
| 👯 **Many files** | Drop files or whole folders (up to 500 files). Identical files are tagged *duplicate*. |
| ⚖️ **Compare** | Two files side by side, plus a line-by-line diff for text. |
| 📤 **Export** | JSON or Markdown report, or a one-click summary. |
| 📲 **Installable** | Install it as an app (PWA) from the live demo. It then works offline. |

<table>
  <tr>
    <td><img src="docs/screenshots/bytes.png" alt="Entropy, histogram and hex view"></td>
    <td><img src="docs/screenshots/compare.png" alt="Comparing two files with a line diff"></td>
  </tr>
  <tr>
    <td><img src="docs/screenshots/archive.png" alt="ZIP contents with a zip-slip warning"></td>
    <td><img src="docs/screenshots/csv.png" alt="CSV column profile"></td>
  </tr>
</table>

## Getting started

**Online:** open the [live demo](https://Ahmadumar-code.github.io/bytesage/).

**Locally:**

```bash
git clone https://github.com/Ahmadumar-code/bytesage.git
cd bytesage
# then just open index.html in Chrome, Edge or Firefox
```

The app installs (PWA) only when served over `http(s)`, for example from GitHub Pages or `npx serve`. Opening the file directly works for everything else.

## Development

```bash
npm test        # 23 unit tests (Node's built-in test runner, no installs)
npm run check   # syntax-check every script
```

Tests build their own sample files (a JPEG with EXIF, real ZIP archives), so the repo holds no binary fixtures. Every push runs them on GitHub Actions, and pushes to `main` redeploy the live demo.

```
index.html            page layout
css/style.css         dark/light theme and responsive layout
js/core.js            helpers: formatting, hashing, text decoding, DOM builder
js/detect.js          magic-byte signatures, ZIP refinement, mismatch checks
js/analyzers.js       text, JSON, CSV, image, EXIF, ZIP, entropy and diff
js/views.js           UI pieces: stats, tables, hex view, histogram, JSON tree, diff
js/export.js          JSON / Markdown / summary reports
js/app.js             state, file and folder intake, rendering
sw.js                 offline cache for the installed app
tests/                unit tests and fixture builders
```

## Limits

- Hashing and byte analysis: files up to 500 MB. Text, JSON and CSV analysis: up to 20 MB (CSV: first 200,000 rows).
- Line diff: files up to 5 MB, first 2,000 lines of each.
- ZIP64 archives (over 4 GB or 65,535 entries) can't be listed yet.
- MD5 isn't offered because browsers' Web Crypto API doesn't support it.

## Security

File content is always inserted as text, never as HTML, so a malicious file can't run code in the page. HTML and SVG files are shown as source or as an image, never as live pages. There are no third-party scripts, analytics or network requests.

## License

[MIT](LICENSE) © 2026 Ahmad Umer
