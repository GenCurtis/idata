/**
 * 11-Gate Portable Automated Dataviz, SHARC, BTAA, Layout-Invariance, Containment & DOM-Parity Benchmark Suite
 * Runs live headless Chromium CDP inspection against built `dist/` bundle:
 *   Gate 0: Zero Runtime Exceptions, Console Errors, or Local Asset Network Failures
 *   Gate 1: Zero-Axis Baseline Z-Order Integrity (no bar/area/stem ever occludes a zero line)
 *   Gate 2: SVG Text Collision & Boundary Clipping Audit (default + ALL Shift Map modes + expanded states)
 *   Gate 3: Chart Grammar Diversity (counts distinct non-redundant visualization types)
 *   Gate 4: WCAG 2.1 AA Text & UI Contrast + APCA Lc + 2-Webfont Discipline
 *   Gate 5: Layout Stability (0px VIEW alignment), 1:1 Square Scatter, Inline Drawers, 1280x720 Cover & Mobile 390px
 *   Gate 6: Accessibility & ARIA Compliance (role="img", aria-label, View Table fallbacks)
 *   Gate 7: Reader-Facing Terminology
 *   Gate 8: Live Rendered DOM-to-JSON Number Parity + TradingView Crosshair, Sankey Hover===Click, Colorblind, Deep-Link & Search
 *   Gate 9: Cross-State Layout & Small-Multiple Scale Invariance (across 1706px [1440p@150%], 1440px, 1085px, 960px)
 *   Gate 10: Site-Wide DOM Child-Overflow & Container Escape Lint (all cards, pills, tiles, buttons & readouts across states)
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.resolve(__dirname, '..', 'dist');
const OUT = process.env.BENCHMARK_OUT_DIR || path.join(os.tmpdir(), 'roster-ledger-benchmark');
const EMIT_OG_PATH = process.env.EMIT_OG_PATH || '';
const SKIP_IMAGES = process.env.BENCHMARK_SKIP_IMAGES === '1';
fs.mkdirSync(OUT, { recursive: true });

function discoverChromium() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  // Scan Playwright cache directories dynamically (no hardcoded revision number or username!)
  const pwRoots = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'ms-playwright') : null,
    path.join(os.homedir(), '.cache', 'ms-playwright'),
  ].filter(Boolean);

  for (const root of pwRoots) {
    if (!fs.existsSync(root)) continue;
    const dirs = fs
      .readdirSync(root)
      .filter((d) => /^chromium(_headless_shell)?-\d+/.test(d))
      .sort()
      .reverse();
    for (const d of dirs) {
      const candidates = [
        path.join(root, d, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
        path.join(root, d, 'chrome-win', 'chrome.exe'),
        path.join(root, d, 'chrome-win64', 'chrome.exe'),
        path.join(root, d, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
        path.join(root, d, 'chrome-linux', 'chrome'),
        path.join(root, d, 'chrome-linux64', 'chrome'),
      ];
      for (const c of candidates) {
        if (fs.existsSync(c)) return c;
      }
    }
  }

  // Standard OS browser binaries (Linux CI runners + Windows + macOS)
  const systemCandidates = [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  for (const c of systemCandidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Could not locate Chromium/Chrome binary. Set CHROME_PATH env variable.');
}

const CHROME = discoverChromium();
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'rl-chrome-'));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

function startStaticServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const cleanUrl = (req.url || '/').split('?')[0];
      const rel = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
      const fullPath = path.join(DIST, rel);
      if (!fullPath.startsWith(DIST) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
  });
}

async function waitForDevTools(port, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) return page.webSocketDebuggerUrl;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Timed out waiting for Chromium DevTools');
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) fn(msg.params || {});
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (res.exceptionDetails) throw new Error(`JS error: ${JSON.stringify(res.exceptionDetails)}`);
    return res.result.value;
  }
  close() {
    this.ws.close();
  }
}

async function waitForRender(cdp) {
  for (let i = 0; i < 50; i += 1) {
    const ready = await cdp.eval(`Boolean(document.querySelector('.hero-floors .court-svg'))`);
    if (ready) {
      await cdp.eval(`document.fonts.ready`);
      await new Promise((r) => setTimeout(r, 250));
      return;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw new Error('Page did not render');
}

async function navigateAndWait(cdp, url) {
  let resolveLoad;
  const loaded = new Promise((r) => {
    resolveLoad = r;
  });
  const onLoad = () => resolveLoad();
  cdp.on('Page.loadEventFired', onLoad);
  const timer = setTimeout(resolveLoad, 8000);
  await cdp.send('Page.navigate', { url });
  await loaded;
  clearTimeout(timer);
  await waitForRender(cdp);
}

async function setViewport(cdp, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: width < 500,
  });
  await new Promise((r) => setTimeout(r, 150));
}

async function screenshot(cdp, filename, destOverride = '') {
  if (SKIP_IMAGES && !destOverride) return;
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
  const dest = destOverride || path.join(OUT, filename);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, Buffer.from(data, 'base64'));
  console.log(`  [IMG] ${path.basename(dest).padEnd(32)} (${fs.statSync(dest).size.toLocaleString()} bytes)`);
}

async function runSvgCollisionAudit(cdp) {
  return cdp.eval(`(() => {
    const issues = [];
    const svgs = [...document.querySelectorAll('svg')];
    svgs.forEach((svg, si) => {
      const sRect = svg.getBoundingClientRect();
      if (sRect.width === 0 || sRect.height === 0) return;
      const chartType = svg.getAttribute('data-chart-type') || 'unknown';
      const texts = [...svg.querySelectorAll('text')]
        .map((el) => ({ txt: (el.textContent || '').trim(), r: el.getBoundingClientRect() }))
        .filter((t) => t.txt.length > 0 && t.r.width > 0 && t.r.height > 0);
      for (const t of texts) {
        if (t.r.right > sRect.right + 2 || t.r.left < sRect.left - 2 || t.r.bottom > sRect.bottom + 2 || t.r.top < sRect.top - 2) {
          issues.push({ type: 'clip', chartType, svg: si, txt: t.txt, ovR: Number((t.r.right - sRect.right).toFixed(1)), ovL: Number((sRect.left - t.r.left).toFixed(1)), ovB: Number((t.r.bottom - sRect.bottom).toFixed(1)) });
        }
      }
      for (let i = 0; i < texts.length; i += 1) {
        for (let j = i + 1; j < texts.length; j += 1) {
          const a = texts[i].r;
          const b = texts[j].r;
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 1.5 && oy > 1.5) {
            issues.push({ type: 'overlap', chartType, svg: si, a: texts[i].txt, b: texts[j].txt, ox: Number(ox.toFixed(1)), oy: Number(oy.toFixed(1)) });
          }
        }
      }
    });
    const scatter = document.querySelector('svg[data-chart-type="shift-vector-map"]');
    if (scatter) {
      const hiDots = [...scatter.querySelectorAll('circle[data-hi="1"]')].map((c) => ({
        id: c.getAttribute('data-team-id'),
        r: c.getBoundingClientRect(),
      }));
      [...scatter.querySelectorAll('text[data-landmark-for]')].forEach((lbl) => {
        const selfId = lbl.getAttribute('data-landmark-for');
        const lr = lbl.getBoundingClientRect();
        for (const d of hiDots) {
          if (d.id === selfId) continue;
          const ox = Math.min(lr.right, d.r.right) - Math.max(lr.left, d.r.left);
          const oy = Math.min(lr.bottom, d.r.bottom) - Math.max(lr.top, d.r.top);
          if (ox > 1 && oy > 1) {
            issues.push({ type: 'label-on-dot', chartType: 'shift-vector-map', label: lbl.textContent.trim(), hitTeamId: d.id, ox: Number(ox.toFixed(1)), oy: Number(oy.toFixed(1)) });
          }
        }
      });
    }
    return { svgCount: svgs.length, issues };
  })()`);
}

async function runDomOverflowAudit(cdp, stateLabel) {
  return cdp.eval(`(() => {
    const issues = [];
    const containers = [
      ...document.querySelectorAll(
        '.exchange-tile, .mini-floor-btn, .team-snap, .seg-group, .seg-btn, .ghost-btn, .cta-btn, .floor-readout-row > .readout-item, .drawer-share-item, .exchange-player-card, .scatter-readout-bar, .scatter-filter-header, .team-drawer-head, .top-nav, .explorer-bar, .clutch-toolbar, .conf-strip-controls, .conf-tear-btn, .conf-collapse-bar, .playbook-item'
      ),
    ];
    for (const c of containers) {
      const cr = c.getBoundingClientRect();
      if (cr.width <= 0 || cr.height <= 0) continue;
      const cs = getComputedStyle(c);
      if (cs.visibility === 'hidden' || cs.display === 'none') continue;
      const cTag = (c.className && typeof c.className === 'string' ? '.' + c.className.trim().split(/\\s+/).join('.') : c.tagName.toLowerCase());

      // Check A: every visible non-popover descendant stays inside container border box
      for (const ch of c.querySelectorAll('*')) {
        if (ch.closest('.search-dropdown') || ch.classList.contains('team-drawer-watermark') || ch.classList.contains('seg-pill') || ch.classList.contains('sr-only')) continue;
        const chs = getComputedStyle(ch);
        if (chs.display === 'none' || chs.visibility === 'hidden' || chs.position === 'absolute') continue;
        // Skip SVG internal primitives (checked by Gate 2)
        if (ch instanceof SVGElement && ch.tagName.toLowerCase() !== 'svg') continue;
        const r = ch.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const ovR = r.right - cr.right;
        const ovL = cr.left - r.left;
        const ovB = r.bottom - cr.bottom;
        if (ovR > 1.2 || ovL > 1.2 || ovB > 1.5) {
          issues.push({
            state: ${JSON.stringify(stateLabel)},
            type: 'child-escape',
            parent: cTag,
            child: (ch.className && typeof ch.className === 'string' ? '.' + ch.className.trim().split(/\\s+/)[0] : ch.tagName.toLowerCase()),
            text: (ch.textContent || '').trim().slice(0, 48),
            ovR: Number(ovR.toFixed(1)),
            ovL: Number(ovL.toFixed(1)),
            ovB: Number(ovB.toFixed(1)),
          });
        }
      }

      // Check B: unintended horizontal overflow on non-scrolling, non-ellipsis containers
      const isScrollable = cs.overflowX === 'auto' || cs.overflowX === 'scroll';
      const isEllipsis = cs.textOverflow === 'ellipsis' && cs.overflowX === 'hidden';
      if (!isScrollable && !isEllipsis && c.scrollWidth - c.clientWidth > 1.5) {
        issues.push({
          state: ${JSON.stringify(stateLabel)},
          type: 'scroll-overflow',
          parent: cTag,
          text: (c.textContent || '').trim().slice(0, 48),
          overflowPx: Number((c.scrollWidth - c.clientWidth).toFixed(1)),
        });
      }
    }
    return issues;
  })()`);
}

async function main() {
  const { server, port } = await startStaticServer();
  const baseUrl = `http://127.0.0.1:${port}/`;
  const debugPort = 9222 + Math.floor(Math.random() * 500);
  const isHeadlessShell = path.basename(CHROME).toLowerCase().includes('headless-shell');
  const chromeArgs = [
    ...(isHeadlessShell ? [] : ['--headless=new']),
    `--remote-debugging-port=${debugPort}`,
    '--disable-gpu',
    '--no-sandbox',
    '--hide-scrollbars',
    `--user-data-dir=${PROFILE}`,
    'about:blank',
  ];
  const chrome = spawn(CHROME, chromeArgs, { stdio: 'ignore' });

  const report = [];
  const pass = (gate, detail) => {
    report.push({ gate, status: 'PASS', detail });
    console.log(`PASS  ${gate}: ${detail}`);
  };
  const fail = (gate, detail) => {
    report.push({ gate, status: 'FAIL', detail });
    console.error(`FAIL  ${gate}: ${detail}`);
  };

  const runtimeErrors = [];
  const consoleErrors = [];
  const localNetFailures = [];
  const reqUrls = new Map();

  try {
    const wsUrl = await waitForDevTools(debugPort);
    const cdp = new CDP(wsUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');

    cdp.on('Runtime.exceptionThrown', (p) => {
      runtimeErrors.push(p.exceptionDetails?.text || JSON.stringify(p));
    });
    cdp.on('Runtime.consoleAPICalled', (p) => {
      if (p.type === 'error') {
        consoleErrors.push((p.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
      }
    });
    cdp.on('Network.requestWillBeSent', (p) => {
      reqUrls.set(p.requestId, p.request?.url || '');
    });
    cdp.on('Network.loadingFailed', (p) => {
      const url = reqUrls.get(p.requestId) || '';
      if (url.startsWith(baseUrl) && !p.canceled) {
        localNetFailures.push(`${url} (${p.errorText})`);
      }
    });

    await setViewport(cdp, 1440, 900);
    await navigateAndWait(cdp, baseUrl);

    // ===== GATE 1: Zero-Axis Baseline Z-Order Integrity =====
    const zAudit = await cdp.eval(`(() => {
      const results = [];
      const violations = [];
      [...document.querySelectorAll('svg')].forEach((svg) => {
        const zeroLines = [...svg.querySelectorAll('[data-axis="zero"]')];
        if (zeroLines.length === 0) return;
        const chartType = svg.getAttribute('data-chart-type') || 'unknown';
        if (chartType === 'shift-vector-map') {
          results.push({ chartType, ok: true });
          return;
        }
        const allShapes = [...svg.querySelectorAll('rect, path, line')];
        const firstZeroIdx = Math.min(...zeroLines.map((z) => allShapes.indexOf(z)));
        const afterShapes = allShapes.slice(firstZeroIdx + 1).filter((el) => el.getAttribute('data-axis') !== 'zero');
        if (afterShapes.length > 0) violations.push({ chartType, afterCount: afterShapes.length });
        else results.push({ chartType, ok: true });
      });
      return { checked: results.length + violations.length, violations, types: results.map(r => r.chartType) };
    })()`);
    if (zAudit.violations.length > 0) fail('Gate 1 (Zero-Axis Z-Order)', JSON.stringify(zAudit.violations));
    else pass('Gate 1 (Zero-Axis Z-Order)', `${zAudit.checked} zero-axis charts verified (${zAudit.types.join(', ')})`);

    // ===== GATE 2 (Default): SVG Text Collision & Clipping =====
    const svgDefault = await runSvgCollisionAudit(cdp);
    if (svgDefault.issues.length > 0) fail('Gate 2 (SVG Collisions Default)', JSON.stringify(svgDefault.issues));

    // ===== GATE 3: Chart Grammar Diversity =====
    const grammars = await cdp.eval(`(() => [...new Set([...document.querySelectorAll('svg[data-chart-type]')].map(s => s.getAttribute('data-chart-type')))])()`);
    if (grammars.length < 7) fail('Gate 3 (Chart Diversity)', `Only ${grammars.length}: ${grammars.join(', ')}`);
    else pass('Gate 3 (Chart Diversity)', `${grammars.length} distinct chart grammars: ${grammars.join(', ')}`);

    // ===== GATE 4: WCAG 2.1 AA / APCA + 2-Webfont Discipline =====
    const wcag = await cdp.eval(`(() => {
      function parseRgb(str) {
        const m = str.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/);
        return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
      }
      function lum([r, g, b]) {
        const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      }
      function ratio(c1, c2) {
        const l1 = lum(c1), l2 = lum(c2);
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      }
      function apcaLc(fg, bg) {
        const y = ([r, g, b]) => {
          const v = 0.2126729 * Math.pow(r / 255, 2.4) + 0.7151522 * Math.pow(g / 255, 2.4) + 0.0721750 * Math.pow(b / 255, 2.4);
          return v >= 0.022 ? v : v + Math.pow(0.022 - v, 1.414);
        };
        const yt = y(fg), yb = y(bg);
        if (Math.abs(yb - yt) < 0.0005) return 0;
        if (yb > yt) {
          const s = (Math.pow(yb, 0.56) - Math.pow(yt, 0.57)) * 1.14;
          return s < 0.1 ? 0 : (s - 0.027) * 100;
        }
        const s = (Math.pow(yb, 0.65) - Math.pow(yt, 0.62)) * 1.14;
        return s > -0.1 ? 0 : Math.abs((s + 0.027) * 100);
      }
      const textSelectors = [
        ['.hero-title', [255, 255, 255]],
        ['.hero-deck', [255, 255, 255]],
        ['.hero-prose', [255, 255, 255]],
        ['.prose-p', [255, 255, 255]],
        ['.chart-h3', [255, 255, 255]],
        ['.chart-sub', [255, 255, 255]],
        ['.bar-label', [255, 255, 255]],
        ['.seg-btn.active', null],
        ['.exchange-detail', [255, 255, 255]],
        ['.scatter-readout-bar', [247, 247, 245]],
      ];
      const checks = textSelectors.map(([sel, bgOverride]) => {
        const el = document.querySelector(sel);
        if (!el) return { sel, ratio: 0, lc: 0 };
        const cs = getComputedStyle(el);
        const fg = parseRgb(cs.color);
        let bg = bgOverride || [255, 255, 255];
        if (!bgOverride && cs.backgroundColor && !cs.backgroundColor.includes('rgba(0, 0, 0, 0)')) bg = parseRgb(cs.backgroundColor);
        return { sel, ratio: Number(ratio(fg, bg).toFixed(2)), lc: Number(apcaLc(fg, bg).toFixed(1)) };
      });
      const failingText = checks.filter((c) => c.ratio < 4.5 || c.lc < 60);
      const uiBorders = ['.ghost-btn', '.search-input'].map((sel) => {
        const el = document.querySelector(sel);
        if (!el) return { sel, ratio: 0 };
        return { sel, ratio: Number(ratio(parseRgb(getComputedStyle(el).borderTopColor), [255, 255, 255]).toFixed(2)) };
      });
      const failingUi = uiBorders.filter((b) => b.ratio < 3.0);
      const loadedFamilies = [...new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/^['"]|['"]$/g, '')))];
      return { checks, failingText, uiBorders, failingUi, loadedFamilies };
    })()`);
    if (wcag.failingText.length > 0 || wcag.failingUi.length > 0 || wcag.loadedFamilies.length > 2) {
      fail('Gate 4 (WCAG 2.1/3 APCA & Fonts)', JSON.stringify(wcag));
    } else {
      pass(
        'Gate 4 (WCAG 2.1/3 APCA & Fonts)',
        `${wcag.checks.length} text classes >= 4.5:1 (min ${Math.min(...wcag.checks.map((c) => c.ratio))}:1, min Lc ${Math.min(...wcag.checks.map((c) => c.lc))}), ${wcag.loadedFamilies.length} font families (${wcag.loadedFamilies.join(' + ')})`,
      );
    }

    // ===== GATE 5: Layout Stability, 1:1 Square, Inline Drawers & Cover Viewport =====
    const measureAlign = async () =>
      cdp.eval(`(() => {
        const svgs = [...document.querySelectorAll('.hero-floors .court-svg')];
        const r0 = svgs[0].getBoundingClientRect();
        const r1 = svgs[1].getBoundingClientRect();
        return { lTop: Number(r0.top.toFixed(2)), rTop: Number(r1.top.toFixed(2)), dLR: Number(Math.abs(r0.top - r1.top).toFixed(2)) };
      })()`);
    const baseAlign = await measureAlign();
    let alignOk = true;
    for (const label of ['Power (79)', 'Mid-Major (284)', 'AP Top 25 vs. Power', 'All D-I (363)']) {
      await cdp.eval(`(() => { [...document.querySelectorAll('.explorer-bar .seg-btn')].find(b => b.textContent.trim() === ${JSON.stringify(label)}).click(); })()`);
      await new Promise((r) => setTimeout(r, 120));
      const a = await measureAlign();
      if (a.dLR > 0.1 || Math.abs(a.lTop - baseAlign.lTop) > 0.1) {
        alignOk = false;
        fail('Gate 5 (VIEW Alignment)', `Drift in ${label}: base=${baseAlign.lTop}, got=${JSON.stringify(a)}`);
      }
    }

    const widthHarmony = await cdp.eval(`(() => {
      const storyW = document.querySelector('.story-section').getBoundingClientRect().width;
      const proseW = document.querySelector('.story-section .prose-block').getBoundingClientRect().width;
      const barH = document.querySelector('.explorer-bar').getBoundingClientRect().height;
      const ovX = document.documentElement.scrollWidth - window.innerWidth;
      const exX = document.querySelector('svg[data-chart-type="exchange-scatter"] line[data-axis="zero"]').getBoundingClientRect().width;
      const exY = document.querySelector('svg[data-chart-type="exchange-scatter"] line[data-axis="y-square"]').getBoundingClientRect().height;
      const sqRatio = Number((exX / exY).toFixed(3));
      const clutchSvgs = [...document.querySelectorAll('svg[data-chart-type="arrow-dumbbell"]')];
      const clutchMinW = Math.min(...clutchSvgs.map((s) => s.getBoundingClientRect().width));
      const clutchMinFont = Math.min(...clutchSvgs.flatMap((s) => [...s.querySelectorAll('text')].map((t) => parseFloat(getComputedStyle(t).fontSize) || 0)));
      const clutchToolbarH = document.querySelector('.clutch-toolbar').getBoundingClientRect().height;
      return { storyW, proseW, ratio: Number((storyW / proseW).toFixed(3)), barH: Number(barH.toFixed(1)), ovX, sqRatio, clutchMinW: Number(clutchMinW.toFixed(1)), clutchMinFont: Number(clutchMinFont.toFixed(1)), clutchToolbarH: Number(clutchToolbarH.toFixed(1)) };
    })()`);
    if (
      widthHarmony.ovX > 1 ||
      widthHarmony.barH > 64 ||
      widthHarmony.ratio > 1.2 ||
      Math.abs(widthHarmony.sqRatio - 1.0) > 0.02 ||
      widthHarmony.clutchMinW < 820 ||
      widthHarmony.clutchMinFont < 11.5 ||
      widthHarmony.clutchToolbarH > 46
    ) {
      fail('Gate 5 (Desktop Layout, 1:1 Square & Clutch Toolbar)', JSON.stringify(widthHarmony));
    }

    // ===== GATE 6: Accessibility & ARIA Compliance =====
    const a11y = await cdp.eval(`(() => {
      const svgs = [...document.querySelectorAll('svg')];
      const missingAria = svgs.filter((s) => {
        const role = s.getAttribute('role');
        return (role !== 'img' && role !== 'group') || !(s.getAttribute('aria-label') || '').trim();
      }).length;
      const tablesToggleCount = [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'View Table').length;
      const hasMain = Boolean(document.querySelector('main#main-content'));
      const hasSkipLink = Boolean(document.querySelector('a.skip-link[href="#main-content"]'));
      const searchCombo = document.getElementById('school-search')?.getAttribute('role') === 'combobox';
      const interactiveSvgBtns = document.querySelectorAll('svg [role="button"][tabindex="0"]').length;
      return { totalSvgs: svgs.length, missingAria, tablesToggleCount, hasMain, hasSkipLink, searchCombo, interactiveSvgBtns };
    })()`);
    if (
      a11y.missingAria > 0 ||
      a11y.tablesToggleCount < 4 ||
      !a11y.hasMain ||
      !a11y.hasSkipLink ||
      !a11y.searchCombo ||
      a11y.interactiveSvgBtns < 15
    ) {
      fail('Gate 6 (A11y / ARIA)', JSON.stringify(a11y));
    } else {
      pass(
        'Gate 6 (A11y / ARIA)',
        `${a11y.totalSvgs}/${a11y.totalSvgs} SVGs ARIA-labeled, <main>+skip-link+combobox OK, ${a11y.interactiveSvgBtns} keyboard SVG buttons, ${a11y.tablesToggleCount} View Table fallbacks`,
      );
    }

    // ===== GATE 7: Reader-Facing Terminology =====
    const visText = await cdp.eval(`document.body.innerText`);
    const BANNED = ['T27', 'HC1', 'bivariate', 'composite residual', 'DuckDB', 'Parquet', 'CVD', 'build_data.py', 'p < 10', 'GSpG', 'Top-decile', 'consec.', 'right-censored', 'pts share', 'box-score impact points', 'confidence intervals', 'NaN', 'undefined'];
    const leaks = BANNED.filter((tok) => visText.includes(tok));
    if (leaks.length > 0) fail('Gate 7 (Reader-Facing Terminology)', `Leaked tokens: ${leaks.join(', ')}`);
    else pass('Gate 7 (Reader-Facing Terminology)', `0/${BANNED.length} unexpected terms in default view (${visText.length.toLocaleString()} chars)`);

    // ===== GATE 8: Live Rendered DOM-to-JSON Number Parity + Interactive Controls =====
    const coreJson = JSON.parse(fs.readFileSync(path.join(DIST, 'data', 'ledger_core.json'), 'utf8'));
    const row2020 = coreJson.season_trend.find((r) => r.season === 2020);
    const row2026 = coreJson.season_trend.find((r) => r.season === 2026);
    const upFlow = coreJson.exchange_rate_2022_2026.flows.find((f) => f.key === 'mid_to_power');
    const downFlow = coreJson.exchange_rate_2022_2026.flows.find((f) => f.key === 'power_to_mid');
    const powOls = coreJson.asymmetric_ledger_ols.power_with_prev_margin.params;
    const powVsGradPct = Math.round((Math.abs(powOls.dep_raw.coef) / Math.abs(powOls.non_portal_exit.coef) - 1) * 100);
    const powRatio2 = (Math.abs(powOls.dep_raw.coef) / powOls.arr_adj.coef).toFixed(2);
    const lastFate = coreJson.top_decile_mid_major.by_origin_season.at(-1);
    const lastUpPct = ((lastFate.n_moved_to_power / lastFate.n_returned_d1) * 100).toFixed(1);
    const lastStayPct = (((lastFate.n_returned_d1 - lastFate.n_changed_school) / lastFate.n_returned_d1) * 100).toFixed(1);
    const apTp = coreJson.tier_portraits_2026.AP_Top_25;

    const requiredLiveTokens = [
      '363 Programs · 2019–20 to 2025–26',
      'Yu-Chao (Curtis) Wang',
      `${(row2020.all.ret_h + row2020.all.ret_t).toFixed(1)}%`,
      `${(row2026.all.ret_h + row2026.all.ret_t).toFixed(1)}%`,
      coreJson.sankey_3stage_2026.total_players.toLocaleString('en-US'),
      `${Math.round((1 - upFlow.ratio) * 100)}% scoring tax`,
      `${upFlow.ratio.toFixed(2)}×`,
      `${downFlow.ratio.toFixed(2)}×`,
      `${powVsGradPct}% more`,
      `${powRatio2}×`,
      `${lastStayPct}%`,
      `${lastUpPct}%`,
      `${apTp.shares.ret_t.toFixed(1)}%`,
      `${apTp.shares.new_d1.toFixed(1)}%`,
    ];
    const missingLive = requiredLiveTokens.filter((tok) => !visText.includes(tok));

    // Test Interactive Exchange Tile Filter
    const exFilterCheck = await cdp.eval(`(async () => {
      const tile = [...document.querySelectorAll('button.exchange-tile')][0];
      if (!tile) return { ok: false, reason: 'missing button.exchange-tile' };
      tile.click();
      await new Promise((r) => setTimeout(r, 80));
      const pressed = tile.getAttribute('aria-pressed') === 'true';
      const hasReset = Boolean(document.querySelector('.scatter-filter-header .readout-clear-btn'));
      tile.click();
      await new Promise((r) => setTimeout(r, 80));
      const resetOk = tile.getAttribute('aria-pressed') === 'false';
      return { ok: pressed && hasReset && resetOk, pressed, hasReset, resetOk };
    })()`);

    // Test Colorblind Mode toggle updates CSS vars + Sankey prose
    const cbCheck = await cdp.eval(`(async () => {
      const btn = [...document.querySelectorAll('.top-nav button.ghost-btn')].find((b) => b.textContent.includes('Colorblind'));
      btn.click();
      await new Promise((r) => setTimeout(r, 80));
      const page = document.querySelector('.page');
      const attr = page.getAttribute('data-cb-mode');
      const negVar = getComputedStyle(page).getPropertyValue('--c-neg').trim().toLowerCase();
      const hasViolet = document.querySelector('#pipeline').innerText.includes('violet = up to Power');
      btn.click();
      await new Promise((r) => setTimeout(r, 80));
      return { ok: attr === 'true' && negVar === '#7a238a' && hasViolet, attr, negVar, hasViolet };
    })()`);

    // Capture key desktop screenshots
    await screenshot(cdp, 'v6_hero_1440x900.png');
    await setViewport(cdp, 1280, 720);
    const coverCheck = await cdp.eval(`(() => {
      const rects = [...document.querySelectorAll('.hero-floors .floor-col')].map((c) => c.getBoundingClientRect());
      const courtBottom = Math.max(...[...document.querySelectorAll('.hero-floors .court-svg')].map((s) => s.getBoundingClientRect().bottom));
      return { courtBottom: Number(courtBottom.toFixed(1)), colBottom: Number(Math.max(...rects.map((r) => r.bottom)).toFixed(1)) };
    })()`);
    await screenshot(cdp, 'v6_cover_1280x720.png');

    if (EMIT_OG_PATH) {
      await setViewport(cdp, 1200, 630);
      await cdp.eval(`(() => {
        const s = document.createElement('style');
        s.id = '__og_card_frame__';
        s.textContent = \`
          body { background: #ffffff !important; }
          .top-nav, .explorer-bar, .hero-prose, .hero-footnote, .readout-planks, .mobile-baseline-strip, .skip-link { display: none !important; }
          .page {
            max-width: 1200px !important;
            height: 630px !important;
            overflow: hidden !important;
            padding: 20px 34px 18px !important;
            background: #ffffff !important;
            border-top: 6px solid #1b3b6f !important;
            box-shadow: inset 0 0 0 1px #d6d6d0 !important;
          }
          .hero-top { grid-template-columns: 1fr !important; padding: 0 0 8px !important; gap: 2px !important; }
          .hero-deck { font-size: 14px !important; font-weight: 700 !important; color: #1b3b6f !important; margin: 0 0 2px !important; }
          .hero-title { font-size: 3.15rem !important; line-height: 0.96 !important; }
          .role-key-strip { padding: 5px 0 !important; margin: 0 0 6px !important; }
          .role-key-desc { display: none !important; }
          .hero-floors { gap: 28px !important; padding: 4px 0 0 !important; }
          .floor-col-head { grid-template-rows: 28px 22px !important; margin-bottom: 4px !important; }
          .floor-col-title { font-size: 25px !important; }
          .floor-sub-right { font-size: 14px !important; font-weight: 700 !important; }
          .floor-readout-row { margin-top: 8px !important; padding-top: 8px !important; }
          .readout-val { font-size: 20px !important; }
        \`;
        document.head.appendChild(s);
        window.scrollTo(0, 0);
      })()`);
      await new Promise((r) => setTimeout(r, 120));
      const ogBounds = await cdp.eval(`(() => {
        const courtBottom = Math.max(...[...document.querySelectorAll('.hero-floors .court-svg')].map((s) => s.getBoundingClientRect().bottom));
        const readoutBottom = Math.max(...[...document.querySelectorAll('.hero-floors .floor-readout-row')].map((s) => s.getBoundingClientRect().bottom));
        return { courtBottom: Number(courtBottom.toFixed(1)), readoutBottom: Number(readoutBottom.toFixed(1)) };
      })()`);
      console.log(`  [OG ] 1200x630 bounds: courtBottom=${ogBounds.courtBottom}px, readoutBottom=${ogBounds.readoutBottom}px`);
      await screenshot(cdp, 'og-image.png', EMIT_OG_PATH);
      await cdp.eval(`document.getElementById('__og_card_frame__')?.remove()`);
      await new Promise((r) => setTimeout(r, 80));
    }

    await setViewport(cdp, 1440, 960);
    await cdp.eval(`document.querySelector('[data-chart-type="sankey-flow"]').closest('.chart-block').scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await new Promise((r) => setTimeout(r, 150));
    await screenshot(cdp, 'v6_act2_sankey_1440.png');

    await cdp.eval(`document.querySelector('.exchange-panel').scrollIntoView({ behavior: 'instant', block: 'center' })`);
    await new Promise((r) => setTimeout(r, 150));
    await screenshot(cdp, 'v6_act2_exchange_square_1440.png');

    await cdp.eval(`document.querySelector('[data-chart-type="mirror-tug"]').scrollIntoView({ behavior: 'instant', block: 'center' })`);
    await new Promise((r) => setTimeout(r, 150));
    await screenshot(cdp, 'v6_act3_mirror_1440.png');

    await cdp.eval(`document.querySelector('#crunch-time').scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await new Promise((r) => setTimeout(r, 150));
    await screenshot(cdp, 'v6_act4_clutch_1440.png');

    await cdp.eval(`document.querySelector('.story-ending').scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await new Promise((r) => setTimeout(r, 150));
    await screenshot(cdp, 'v6_ending_playbook_1440.png');

    // ===== GATE 9: Cross-State Layout & Small-Multiple Scale Invariance =====
    // Verifies 0px column-count, card-size, readout-track, table-column & chart-top jumps across ALL tabs/filters
    // including 1440p @ 150% DPI scaling (1706px CSS width), 1440px desktop, and 960px tablet!
    const invarianceFailures = [];

    const checkGalleryInvariance = async (vpW, vpH, expectedCols) => {
      await setViewport(cdp, vpW, vpH);
      const res = await cdp.eval(`(async () => {
        const sec = document.querySelector('.b10-section');
        sec.scrollIntoView({ behavior: 'instant', block: 'start' });
        await new Promise((r) => setTimeout(r, 80));
        const confs = ['Big Ten', 'SEC', 'ACC', 'Big 12', 'Big East'];
        const snapshots = [];
        for (const c of confs) {
          const btn = [...document.querySelectorAll('.conf-strip-controls .seg-btn')].find((b) => b.textContent.trim() === c);
          btn.click();
          await new Promise((r) => setTimeout(r, 90));
          const grid = document.querySelector('.b10-grid');
          const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
          const gTop = grid.getBoundingClientRect().top;
          const cards = [...grid.querySelectorAll('.mini-floor-btn')].map((el) => {
            const r = el.getBoundingClientRect();
            return { w: r.width, h: r.height };
          });
          const minW = Math.min(...cards.map((x) => x.w));
          const maxW = Math.max(...cards.map((x) => x.w));
          const minH = Math.min(...cards.map((x) => x.h));
          const maxH = Math.max(...cards.map((x) => x.h));
          snapshots.push({ c, cols, gTop: Number(gTop.toFixed(2)), w: Number(minW.toFixed(2)), h: Number(minH.toFixed(2)), intraDW: Number((maxW - minW).toFixed(2)), intraDH: Number((maxH - minH).toFixed(2)) });
        }
        // Reset back to Big Ten and verify all 4 Sort modes keep identical card geometry
        [...document.querySelectorAll('.conf-strip-controls .seg-btn')].find((b) => b.textContent.trim() === 'Big Ten').click();
        await new Promise((r) => setTimeout(r, 90));
        const sorts = ['Returning %', 'Transfer %', 'Pts Margin', 'A–Z'];
        const sortSnaps = [];
        for (const s of sorts) {
          const btn = [...document.querySelectorAll('.strip-head .seg-btn')].find((b) => b.textContent.trim() === s);
          btn.click();
          await new Promise((r) => setTimeout(r, 70));
          const grid = document.querySelector('.b10-grid');
          const cards = [...grid.querySelectorAll('.mini-floor-btn')].map((el) => el.getBoundingClientRect());
          sortSnaps.push({
            s,
            gTop: Number(grid.getBoundingClientRect().top.toFixed(2)),
            w: Number(cards[0].width.toFixed(2)),
            h: Number(cards[0].height.toFixed(2)),
            intraDH: Number((Math.max(...cards.map((r) => r.height)) - Math.min(...cards.map((r) => r.height))).toFixed(2)),
          });
        }
        [...document.querySelectorAll('.strip-head .seg-btn')].find((b) => b.textContent.trim() === 'Returning %').click();
        await new Promise((r) => setTimeout(r, 70));
        return { snapshots, sortSnaps };
      })()`);
      const base = res.snapshots[0];
      for (const s of res.snapshots) {
        if (
          s.cols !== expectedCols ||
          s.cols !== base.cols ||
          Math.abs(s.w - base.w) > 0.5 ||
          Math.abs(s.h - base.h) > 0.5 ||
          Math.abs(s.gTop - base.gTop) > 0.5 ||
          s.intraDW > 0.5 ||
          s.intraDH > 0.5
        ) {
          invarianceFailures.push({ scope: `gallery@${vpW}px`, expectedCols, base, failed: s });
        }
      }
      const sBase = res.sortSnaps[0];
      for (const s of res.sortSnaps) {
        if (Math.abs(s.w - sBase.w) > 0.5 || Math.abs(s.h - sBase.h) > 0.5 || Math.abs(s.gTop - sBase.gTop) > 0.5 || s.intraDH > 0.5) {
          invarianceFailures.push({ scope: `gallery-sort@${vpW}px`, sBase, failed: s });
        }
      }
      return res;
    };

    await checkGalleryInvariance(1706, 960, 6); // 1440p @ 150% DPI scaling
    await checkGalleryInvariance(1440, 960, 6); // Standard desktop
    await checkGalleryInvariance(1085, 960, 6); // Tightest 6-column width right above 1080px breakpoint
    await checkGalleryInvariance(960, 960, 4);  // Tablet / narrow desktop 4-column width

    await setViewport(cdp, 1440, 960);
    // Capture Big 12 gallery screenshot verifying 6-column consistency with Big Ten
    await cdp.eval(`(() => {
      [...document.querySelectorAll('.conf-strip-controls .seg-btn')].find((b) => b.textContent.trim() === 'Big 12').click();
      document.querySelector('.b10-section').scrollIntoView({ behavior: 'instant', block: 'start' });
    })()`);
    await new Promise((r) => setTimeout(r, 140));
    await screenshot(cdp, 'v6_gallery_big12_uniform_1440.png');
    await cdp.eval(`[...document.querySelectorAll('.conf-strip-controls .seg-btn')].find((b) => b.textContent.trim() === 'Big Ten').click()`);
    await new Promise((r) => setTimeout(r, 120));

    // Check cross-state spatial invariance on ALL other interactive charts/panels at 1440px
    const crossChartInv = await cdp.eval(`(async () => {
      const fails = [];

      // A) Hero readout column widths & single-line height across all 4 VIEW modes
      window.scrollTo(0, 0);
      await new Promise((r) => setTimeout(r, 60));
      const readHero = () => {
        const rows = [...document.querySelectorAll('.hero-floors .floor-readout-row')];
        return rows.map((row) => {
          const items = [...row.querySelectorAll('.readout-item')];
          return {
            widths: items.map((el) => Number(el.getBoundingClientRect().width.toFixed(2))),
            heights: items.map((el) => Number(el.getBoundingClientRect().height.toFixed(2))),
          };
        });
      };
      const heroBase = readHero();
      for (const lbl of ['Power (79)', 'Mid-Major (284)', 'AP Top 25 vs. Power', 'All D-I (363)']) {
        [...document.querySelectorAll('.explorer-bar .seg-btn')].find((b) => b.textContent.trim() === lbl).click();
        await new Promise((r) => setTimeout(r, 90));
        const cur = readHero();
        for (let ci = 0; ci < 2; ci += 1) {
          for (let k = 0; k < 4; k += 1) {
            if (Math.abs(cur[ci].widths[k] - heroBase[ci].widths[k]) > 0.5 || Math.abs(cur[ci].heights[k] - heroBase[ci].heights[k]) > 0.5) {
              fails.push({ scope: 'hero-readout', lbl, ci, k, base: heroBase[ci], cur: cur[ci] });
            }
          }
        }
      }

      // B) Sankey 5 flow presets keep Sankey SVG top & width 0px invariant
      const sankeySvg = document.querySelector('svg[data-chart-type="sankey-flow"]');
      const sankeyBlock = sankeySvg.closest('.chart-block');
      sankeyBlock.scrollIntoView({ behavior: 'instant', block: 'start' });
      await new Promise((r) => setTimeout(r, 80));
      const s0 = sankeySvg.getBoundingClientRect();
      for (const btn of [...sankeyBlock.querySelectorAll('.seg-btn')]) {
        btn.click();
        await new Promise((r) => setTimeout(r, 80));
        const sr = sankeySvg.getBoundingClientRect();
        if (Math.abs(sr.top - s0.top) > 0.5 || Math.abs(sr.width - s0.width) > 0.5) {
          fails.push({ scope: 'sankey-preset', btn: btn.textContent.trim(), dTop: sr.top - s0.top, dW: sr.width - s0.width });
        }
      }
      sankeyBlock.querySelector('.seg-btn').click();
      await new Promise((r) => setTimeout(r, 80));

      // C) Sankey Conference Explorer keeps exact same thead th column widths across all 6 tested conference buckets
      let refCols = null;
      for (const nodeId of ['s2-b10', 's2-sec', 's2-b12', 's2-acc', 's2-be', 's2-umid']) {
        sankeySvg.querySelector('[data-sankey-node="' + nodeId + '"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 260));
        const drawer = document.getElementById('sankey-conf-drawer');
        const cols = [...drawer.querySelectorAll('thead th')].map((th) => Number(th.getBoundingClientRect().width.toFixed(2)));
        if (!refCols) refCols = cols;
        else {
          const maxD = Math.max(...cols.map((w, i) => Math.abs(w - refCols[i])));
          if (maxD > 0.5) fails.push({ scope: 'sankey-conf-cols', nodeId, maxD, refCols, cols });
        }
      }
      document.querySelector('#sankey-conf-drawer .ghost-btn')?.click();
      await new Promise((r) => setTimeout(r, 280));

      // D) Exchange Scatter 4 KPI filter tiles keep scatter SVG top & width 0px invariant
      const exSvg = document.querySelector('svg[data-chart-type="exchange-scatter"]');
      exSvg.closest('.exchange-panel').scrollIntoView({ behavior: 'instant', block: 'center' });
      await new Promise((r) => setTimeout(r, 80));
      const e0 = exSvg.getBoundingClientRect();
      const tiles = [...document.querySelectorAll('button.exchange-tile')];
      for (let i = 0; i < tiles.length; i += 1) {
        tiles[i].click();
        await new Promise((r) => setTimeout(r, 70));
        const er = exSvg.getBoundingClientRect();
        if (Math.abs(er.top - e0.top) > 0.5 || Math.abs(er.width - e0.width) > 0.5) {
          fails.push({ scope: 'exchange-filter', tileIdx: i, dTop: er.top - e0.top, dW: er.width - e0.width });
        }
      }
      tiles[tiles.length - 1].click(); // reset to all
      await new Promise((r) => setTimeout(r, 70));

      // E) Shift Vector Map 4 view modes keep SVG top, width & height 0px invariant
      const shiftSvg = document.querySelector('svg[data-chart-type="shift-vector-map"]');
      const shiftBlock = shiftSvg.closest('.chart-block');
      shiftBlock.scrollIntoView({ behavior: 'instant', block: 'center' });
      await new Promise((r) => setTimeout(r, 80));
      const sh0 = shiftSvg.getBoundingClientRect();
      for (const btn of [...shiftBlock.querySelectorAll('.seg-btn')]) {
        btn.click();
        await new Promise((r) => setTimeout(r, 80));
        const shr = shiftSvg.getBoundingClientRect();
        if (Math.abs(shr.top - sh0.top) > 0.5 || Math.abs(shr.width - sh0.width) > 0.5 || Math.abs(shr.height - sh0.height) > 0.5) {
          fails.push({ scope: 'shift-mode', btn: btn.textContent.trim(), dTop: shr.top - sh0.top, dW: shr.width - sh0.width, dH: shr.height - sh0.height });
        }
      }
      shiftBlock.querySelector('.seg-btn').click();
      await new Promise((r) => setTimeout(r, 80));

      // F) Crunch Time Final 5 Min vs Final 2 Min keeps all 3 dumbbell SVGs 0px invariant
      const clutchSec = document.querySelector('#crunch-time');
      clutchSec.scrollIntoView({ behavior: 'instant', block: 'start' });
      await new Promise((r) => setTimeout(r, 80));
      const readClutch = () => [...clutchSec.querySelectorAll('svg[data-chart-type="arrow-dumbbell"]')].map((s) => {
        const r = s.getBoundingClientRect();
        return { top: Number(r.top.toFixed(2)), w: Number(r.width.toFixed(2)), h: Number(r.height.toFixed(2)) };
      });
      const cl0 = readClutch();
      const clBtns = [...clutchSec.querySelectorAll('.clutch-toolbar .seg-btn')];
      clBtns[1].click();
      await new Promise((r) => setTimeout(r, 120));
      const cl1 = readClutch();
      for (let i = 0; i < cl0.length; i += 1) {
        if (Math.abs(cl1[i].top - cl0[i].top) > 0.5 || Math.abs(cl1[i].w - cl0[i].w) > 0.5 || Math.abs(cl1[i].h - cl0[i].h) > 0.5) {
          fails.push({ scope: 'clutch-window', band: i, base: cl0[i], cur: cl1[i] });
        }
      }
      clBtns[0].click();
      await new Promise((r) => setTimeout(r, 80));

      return fails;
    })()`);
    invarianceFailures.push(...crossChartInv);

    if (invarianceFailures.length > 0) {
      fail('Gate 9 (Cross-State Layout & Scale Invariance)', JSON.stringify(invarianceFailures));
    } else {
      pass(
        'Gate 9 (Cross-State Layout & Scale Invariance)',
        '0px column/card/track/chart jumps across all 5 Power Leagues (1706/1440/1085/960px), 4 Sort modes, 4 Hero views, 5 Sankey presets, 6 Sankey conf tables, 5 Exchange filters, 4 Shift modes & 2 Clutch windows',
      );
    }

    // Test ALL 4 Shift Vector Map modes for 0 SVG collisions/clips + capture zoomed AP Top 25 & split Biggest Swings!
    const shiftModeCollisions = [];
    for (const [modeLabel, imgName] of [
      ['AP Top 25 Shifts', 'v6_shift_ap25_zoomed_1440.png'],
      ['Biggest Swings', 'v6_shift_swings_split_1440.png'],
      ['All 363 Positions', null],
    ]) {
      await cdp.eval(`(() => {
        const blk = document.querySelector('svg[data-chart-type="shift-vector-map"]').closest('.chart-block');
        [...blk.querySelectorAll('.seg-btn')].find((b) => b.textContent.includes(${JSON.stringify(modeLabel)}))?.click();
        blk.scrollIntoView({ behavior: 'instant', block: 'center' });
      })()`);
      await new Promise((r) => setTimeout(r, 150));
      const audit = await runSvgCollisionAudit(cdp);
      if (audit.issues.length > 0) shiftModeCollisions.push({ modeLabel, issues: audit.issues });
      if (imgName) await screenshot(cdp, imgName);
    }
    await cdp.eval(`(() => {
      const blk = document.querySelector('svg[data-chart-type="shift-vector-map"]').closest('.chart-block');
      [...blk.querySelectorAll('.seg-btn')].find((b) => b.textContent.includes('Big Ten Shifts'))?.click();
    })()`);
    await new Promise((r) => setTimeout(r, 120));

    // ===== GATE 10: Site-Wide DOM Containment & Zero Child-Overflow Audit =====
    const domOverflowIssues = [];
    await setViewport(cdp, 1440, 960);
    domOverflowIssues.push(...(await runDomOverflowAudit(cdp, 'default@1440')));

    // Exercise ALL 4 Exchange Rate KPI filter tiles (including Power -> Power active state!)
    await cdp.eval(`document.querySelector('.exchange-panel').scrollIntoView({ behavior: 'instant', block: 'center' })`);
    await new Promise((r) => setTimeout(r, 100));
    for (let ti = 0; ti < 4; ti += 1) {
      await cdp.eval(`document.querySelectorAll('button.exchange-tile')[${ti}]?.click()`);
      await new Promise((r) => setTimeout(r, 70));
      domOverflowIssues.push(...(await runDomOverflowAudit(cdp, `exchange-tile-${ti}-active@1440`)));
      if (ti === 2) await screenshot(cdp, 'v6_exchange_p2p_active_1440.png');
    }
    await cdp.eval(`document.querySelectorAll('button.exchange-tile')[3]?.click()`);
    await new Promise((r) => setTimeout(r, 70));

    // Check tightest 6-col desktop breakpoint (1085px) & 1440p @ 150% (1706px)
    await setViewport(cdp, 1085, 960);
    domOverflowIssues.push(...(await runDomOverflowAudit(cdp, 'tight-6col@1085')));
    await setViewport(cdp, 1706, 960);
    domOverflowIssues.push(...(await runDomOverflowAudit(cdp, '1440p-150pct@1706')));
    await setViewport(cdp, 1440, 960);

    // Inline tear expander + All 31 + Final 2 Min + All 363 + smooth collapse
    const tearCheck = await cdp.eval(`(async () => {
      const tear = document.querySelector('.conf-tear-btn');
      if (!tear) return { ok: false };
      tear.scrollIntoView({ behavior: 'instant', block: 'center' });
      await new Promise((r) => setTimeout(r, 80));
      const y0 = window.scrollY;
      tear.click();
      await new Promise((r) => setTimeout(r, 340));
      const y1 = window.scrollY;
      const expandedSvgs = [...document.querySelectorAll('.conf-balance-stack svg[data-chart-type="gross-net-balance"]')].length;
      const hasCollapse = Boolean(document.querySelector('.conf-collapse-bar'));
      return { ok: Math.abs(y1 - y0) <= 1 && expandedSvgs === 3 && hasCollapse, dY: Math.abs(y1 - y0), expandedSvgs };
    })()`);
    await cdp.eval(`(() => {
      [...document.querySelectorAll('.seg-btn')].find(b => b.textContent.includes('Final 2 Min'))?.click();
      [...document.querySelectorAll('.seg-btn')].find(b => b.textContent.trim() === 'All 363 Positions')?.click();
    })()`);
    await new Promise((r) => setTimeout(r, 150));
    const svgExpanded = await runSvgCollisionAudit(cdp);
    if (svgExpanded.issues.length > 0) fail('Gate 2 (SVG Collisions Expanded)', JSON.stringify(svgExpanded.issues));
    await cdp.eval(`document.querySelector('.conf-collapse-bar')?.click()`);
    await new Promise((r) => setTimeout(r, 320));

    // Sankey hover zero-jitter + Big 12 UCF fixed columns & smooth close
    const sankeyUcfCheck = await cdp.eval(`(async () => {
      const svg = document.querySelector('svg[data-chart-type="sankey-flow"]');
      svg.closest('.chart-block').scrollIntoView({ behavior: 'instant', block: 'start' });
      await new Promise((r) => setTimeout(r, 80));
      const top0 = svg.getBoundingClientRect().top;
      let maxJitter = 0;
      for (const sel of ['[data-sankey-node="s1-sec"]', '[data-sankey-node="s2-b10"]', '[data-ribbon-12]']) {
        const el = svg.querySelector(sel);
        if (!el) continue;
        el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 35));
        maxJitter = Math.max(maxJitter, Math.abs(svg.getBoundingClientRect().top - top0));
        el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
      }
      svg.querySelector('[data-sankey-node="s2-b12"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 340));
      const drawer = document.getElementById('sankey-conf-drawer');
      const colsBefore = [...drawer.querySelectorAll('thead th')].map((th) => th.getBoundingClientRect().width);
      const ucfRow = [...drawer.querySelectorAll('tr.conf-drill-row')].find((r) => r.textContent.includes('UCF'));
      const hBefore = ucfRow.querySelector('.conf-top-transfers').getBoundingClientRect().height;
      ucfRow.click();
      await new Promise((r) => setTimeout(r, 320));
      const colsAfter = [...drawer.querySelectorAll('thead th')].map((th) => th.getBoundingClientRect().width);
      const hAfter = ucfRow.querySelector('.conf-top-transfers').getBoundingClientRect().height;
      const maxColDelta = Math.max(...colsBefore.map((w, i) => Math.abs(w - colsAfter[i])));
      ucfRow.click();
      await new Promise((r) => setTimeout(r, 40));
      const animOut = drawer.querySelector('tr.conf-drill-detail-row')?.getAttribute('data-open') === 'false';
      await new Promise((r) => setTimeout(r, 280));
      drawer.querySelector('.ghost-btn').click();
      await new Promise((r) => setTimeout(r, 320));
      return { ok: maxJitter < 0.1 && maxColDelta < 0.2 && Math.abs(hAfter - hBefore) < 0.2 && animOut, maxJitter, maxColDelta, dH: Math.abs(hAfter - hBefore), animOut };
    })()`);

    // Gallery Iowa pure gold border + branded drawer
    const iowaCheck = await cdp.eval(`(async () => {
      const grid = document.querySelector('.b10-grid');
      grid.scrollIntoView({ behavior: 'instant', block: 'start' });
      await new Promise((r) => setTimeout(r, 80));
      const y0 = window.scrollY;
      const btn = [...grid.querySelectorAll('.mini-floor-btn')].find((b) => b.textContent.includes('Iowa'));
      btn.click();
      await new Promise((r) => setTimeout(r, 400));
      const dY = Math.abs(window.scrollY - y0);
      const drawer = document.getElementById('gallery-roster-drawer');
      const borderW = parseFloat(getComputedStyle(btn).borderTopWidth);
      const borderCol = getComputedStyle(btn).borderTopColor;
      const ok = Boolean(drawer) && dY <= 1 && borderW >= 2 && borderCol !== 'rgb(25, 25, 25)';
      return { ok, dY, borderW, borderCol };
    })()`);

    if (svgDefault.issues.length === 0 && svgExpanded.issues.length === 0 && shiftModeCollisions.length === 0) {
      pass('Gate 2 (SVG Collisions & Clipping)', `0 text overlaps/clips across default (${svgDefault.svgCount} SVGs) + all 4 Shift Map modes + expanded (${svgExpanded.svgCount} SVGs)`);
    } else if (shiftModeCollisions.length > 0) {
      fail('Gate 2 (Shift Vector Map Modes)', JSON.stringify(shiftModeCollisions));
    }

    // Test School Search: all 18 Big Ten schools on empty focus + school-name priority over conference ("st" != Marquette) + dropdown width >= 280px + historical season drawer notice + Deep-link (?team=26&season=2023)
    await navigateAndWait(cdp, `${baseUrl}?team=26&season=2023`);
    const deepLinkCheck = await cdp.eval(`(async () => {
      const titles = [...document.querySelectorAll('.hero-floors .floor-col-title')].map((h) => h.textContent.trim());
      const leftOk = titles[0].includes('2022–23');
      const rightOk = titles[1].includes('UCLA') && titles[1].includes('2022–23');
      const hasVerdict = Boolean(document.querySelector('#team-roster-drawer .team-drawer-verdict'));
      const seasonNotice = document.querySelector('#team-roster-drawer .drawer-season-notice')?.textContent?.trim() || '';
      const seasonNoticeOk = seasonNotice.includes('2022–23') && seasonNotice.includes('2025–26');
      const input = document.getElementById('school-search');
      input.focus();
      input.click();
      let listbox = null;
      for (let i = 0; i < 15; i += 1) {
        listbox = document.getElementById('school-search-listbox');
        if (listbox) break;
        await new Promise((r) => setTimeout(r, 40));
      }
      if (!listbox) return { ok: false, reason: 'school-search-listbox did not open on focus+click', titles };
      const ddRect = listbox.getBoundingClientRect();
      const ddWideOk = ddRect.width >= 280;
      const emptyOpts = [...document.querySelectorAll('#school-search-listbox [role="option"]')].map((li) => li.textContent.trim());
      const b10InDropdown = emptyOpts.filter((txt) => txt.includes('Big Ten')).length;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      // Search "st": school name starting with St must outrank Big East (Marquette)
      setter.call(input, 'st');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 80));
      const firstStOpt = document.querySelector('#school-search-listbox [role="option"] strong')?.textContent?.trim() || '';
      const stRankOk = firstStOpt.toLowerCase().startsWith('st') && !firstStOpt.toLowerCase().includes('marquette');
      // Search "Purdue" and select
      setter.call(input, 'Purdue');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 80));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      await new Promise((r) => setTimeout(r, 120));
      const afterTitle = [...document.querySelectorAll('.hero-floors .floor-col-title')][1].textContent.trim();
      return {
        ok: leftOk && rightOk && hasVerdict && seasonNoticeOk && ddWideOk && b10InDropdown === 18 && stRankOk && afterTitle.includes('Purdue'),
        titles,
        hasVerdict,
        seasonNoticeOk,
        ddWidth: Number(ddRect.width.toFixed(1)),
        b10InDropdown,
        firstStOpt,
        afterTitle,
      };
    })()`);

    // Test Historical 2019-20 Power Conference count (75 teams, incl. Pac-12) + Crunch Time dot-plot honesty (0 bars > 12px, explicit 35%-55% ticks, inline n=)
    await navigateAndWait(cdp, `${baseUrl}?scope=power&season=2020`);
    const histAndClutchCheck = await cdp.eval(`(() => {
      const rightBadge = [...document.querySelectorAll('.hero-floors .floor-meta-tag, .hero-floors .floor-badge')][1]?.textContent?.trim() || '';
      const rightSub = [...document.querySelectorAll('.hero-floors .floor-sub-left')][1]?.textContent?.trim() || '';
      const histOk = rightBadge === '75 teams' && rightSub.includes('Pac-12');
      const clutchSvgs = [...document.querySelectorAll('svg[data-chart-type="arrow-dumbbell"]')];
      const wideRects = clutchSvgs.flatMap((s) => [...s.querySelectorAll('rect')].filter((r) => parseFloat(r.getAttribute('width') || '0') > 12));
      const clutchTxt = clutchSvgs.map((s) => s.textContent || '').join(' ');
      const hasScaleTicks = ['35%', '40%', '45%', '50%', '55%'].every((tk) => clutchTxt.includes(tk));
      const hasSampleSizes = clutchTxt.includes('n=113') && clutchTxt.includes('n=236');
      return { ok: histOk && wideRects.length === 0 && hasScaleTicks && hasSampleSizes, rightBadge, rightSub, wideRectCount: wideRects.length, hasScaleTicks, hasSampleSizes };
    })()`);
    await navigateAndWait(cdp, baseUrl);

    // Test TradingView-style crosshair scrubber on Top-10% mid-major area chart
    const tvCrosshairCheck = await cdp.eval(`(async () => {
      const svg = document.querySelector('svg[data-chart-type="stacked-area-fates"]');
      const block = svg.closest('.chart-block');
      block.scrollIntoView({ behavior: 'instant', block: 'center' });
      await new Promise((r) => setTimeout(r, 100));
      const r0 = svg.getBoundingClientRect();
      // Target index 7 ('24 -> '25): xLine(7) = 58 + (7/8)*(728-58) = 644.25 in 860 viewBox
      const targetClientX = r0.left + (644.25 / 860) * r0.width;
      const targetClientY = r0.top + (120 / 302) * r0.height;
      svg.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: targetClientX, clientY: targetClientY }));
      await new Promise((r) => setTimeout(r, 80));
      const hasCrosshair = Boolean(svg.querySelector('[data-tv-crosshair="1"]'));
      const readoutTxt = block.querySelector('[data-fate-readout="1"]').textContent.trim();
      const dTop = Math.abs(svg.getBoundingClientRect().top - r0.top);
      // Pin by click, verify crosshair stays pinned after mouseleave
      svg.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: targetClientX, clientY: targetClientY }));
      svg.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 80));
      const staysPinned = Boolean(svg.querySelector('[data-tv-crosshair="1"]'));
      return {
        ok: hasCrosshair && staysPinned && dTop < 0.2 && readoutTxt.includes('2023–24 → 2024–25') && readoutTxt.includes('29 to Power'),
        hasCrosshair,
        staysPinned,
        dTop,
        readoutTxt,
      };
    })()`);
    await screenshot(cdp, 'v6_tv_crosshair_1440.png');
    const svgCrosshairAudit = await runSvgCollisionAudit(cdp);
    await cdp.eval(`document.querySelector('[data-fate-readout="1"] .readout-clear-btn')?.click()`);
    await new Promise((r) => setTimeout(r, 60));

    // Test Sankey 100% Hover === Click ribbon parity AND distinct Stage 1 (Departed) vs Stage 2 (Arrived) drawers
    const sankeyParityCheck = await cdp.eval(`(async () => {
      const svg = document.querySelector('svg[data-chart-type="sankey-flow"]');
      svg.closest('.chart-block').scrollIntoView({ behavior: 'instant', block: 'start' });
      await new Promise((r) => setTimeout(r, 80));
      const getActiveRibbons = () => ({
        r12: [...svg.querySelectorAll('[data-ribbon-12][data-active="1"]')].map((e) => e.getAttribute('data-ribbon-12')).sort().join(','),
        r23: [...svg.querySelectorAll('[data-ribbon-23][data-active="1"]')].map((e) => e.getAttribute('data-ribbon-23')).sort().join(','),
      });

      // Stage 1 (Left): Upper Mid-Major (Departed / OUT)
      const s1 = svg.querySelector('[data-sankey-node="s1-umid"]');
      s1.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 50));
      const s1Hover = getActiveRibbons();
      s1.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      s1.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 320));
      const s1Click = getActiveRibbons();
      const d1 = document.getElementById('sankey-conf-drawer');
      const s1Dir = d1?.getAttribute('data-direction');
      const s1Title = d1?.querySelector('.team-drawer-title')?.textContent?.trim() || '';
      const s1LastTh = d1?.querySelector('thead th:last-child')?.textContent?.trim() || '';
      const s1Cols = [...(d1?.querySelectorAll('thead th') || [])].map((th) => th.getBoundingClientRect().width);

      // Stage 2 (Middle): Upper Mid-Major (Arrived / IN)
      const s2 = svg.querySelector('[data-sankey-node="s2-umid"]');
      s2.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 50));
      const s2Hover = getActiveRibbons();
      s2.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      s2.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 320));
      const s2Click = getActiveRibbons();
      const d2 = document.getElementById('sankey-conf-drawer');
      const s2Dir = d2?.getAttribute('data-direction');
      const s2Title = d2?.querySelector('.team-drawer-title')?.textContent?.trim() || '';
      const s2LastTh = d2?.querySelector('thead th:last-child')?.textContent?.trim() || '';
      const s2Cols = [...(d2?.querySelectorAll('thead th') || [])].map((th) => th.getBoundingClientRect().width);
      const colShift = Math.max(...s1Cols.map((w, i) => Math.abs(w - s2Cols[i])));

      // Leave Stage 1 open briefly for screenshot, then close
      s1.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 260));
      return {
        ok:
          s1Hover.r12 === s1Click.r12 &&
          s1Hover.r23 === s1Click.r23 &&
          s2Hover.r12 === s2Click.r12 &&
          s2Hover.r23 === s2Click.r23 &&
          s1Click.r12 !== s2Click.r12 &&
          s1Dir === 'from' &&
          s2Dir === 'to' &&
          s1Title.includes('Departed Upper Mid-Major') &&
          s2Title.includes('Upper Mid-Major Arrivals') &&
          s1LastTh.includes('Departing') &&
          s2LastTh.includes('Incoming') &&
          colShift < 0.5,
        s1Parity: s1Hover.r12 === s1Click.r12 && s1Hover.r23 === s1Click.r23,
        s2Parity: s2Hover.r12 === s2Click.r12 && s2Hover.r23 === s2Click.r23,
        distinctViews: s1Click.r12 !== s2Click.r12,
        s1Dir,
        s2Dir,
        s1Title,
        s2Title,
        colShift: Number(colShift.toFixed(2)),
      };
    })()`);
    await screenshot(cdp, 'v6_sankey_s1_umid_out_1440.png');
    // Also verify Big Ten Sankey drawer at 1440px: 0 truncated team names + NO false Pac-12 footnote!
    const b10SankeyQuality = await cdp.eval(`(async () => {
      const svg = document.querySelector('svg[data-chart-type="sankey-flow"]');
      svg.querySelector('[data-sankey-node="s2-b10"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 320));
      const drawer = document.getElementById('sankey-conf-drawer');
      drawer.scrollIntoView({ behavior: 'instant', block: 'start' });
      await new Promise((r) => setTimeout(r, 80));
      const truncated = [...drawer.querySelectorAll('.conf-team-name')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.textContent.trim());
      const hasFalsePac12 = drawer.textContent.includes('Pac-12');
      return { ok: truncated.length === 0 && !hasFalsePac12, truncated, hasFalsePac12 };
    })()`);
    await screenshot(cdp, 'v6_sankey_b10_drawer_1440.png');
    await cdp.eval(`document.querySelector('#sankey-conf-drawer .ghost-btn')?.click()`);
    await new Promise((r) => setTimeout(r, 280));

    if (
      missingLive.length > 0 ||
      !exFilterCheck.ok ||
      !cbCheck.ok ||
      !deepLinkCheck.ok ||
      !histAndClutchCheck.ok ||
      !b10SankeyQuality.ok ||
      !tvCrosshairCheck.ok ||
      svgCrosshairAudit.issues.length > 0 ||
      !sankeyParityCheck.ok
    ) {
      fail(
        'Gate 8 (Live DOM-to-JSON Parity & Interactions)',
        JSON.stringify({
          missingLive,
          exFilterCheck,
          cbCheck,
          deepLinkCheck,
          histAndClutchCheck,
          b10SankeyQuality,
          tvCrosshairCheck,
          svgCrosshairIssues: svgCrosshairAudit.issues,
          sankeyParityCheck,
        }),
      );
    } else {
      pass(
        'Gate 8 (Live DOM-to-JSON Parity & Interactions)',
        `${requiredLiveTokens.length}/${requiredLiveTokens.length} live JSON stats + TradingView crosshair, Sankey Hover===Click & Big Ten 0-truncation/0-Pac12-bug, Historical 75-team Pac-12, Crunch dot-plot, Colorblind, Exchange Filter, Deep-link & Search OK`,
      );
    }

    // Check Sankey drawer containment at tablet and mobile widths.
    await setViewport(cdp, 768, 900);
    await cdp.eval(`(async () => {
      const svg = document.querySelector('svg[data-chart-type="sankey-flow"]');
      svg.closest('.chart-block').scrollIntoView({ behavior: 'instant', block: 'start' });
      svg.querySelector('[data-sankey-node="s2-b10"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 340));
    })()`);
    const tabletSankeyOvX = await cdp.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    await cdp.eval(`document.querySelector('#sankey-conf-drawer .ghost-btn')?.click()`);
    await new Promise((r) => setTimeout(r, 260));

    // Mobile 390x844 audit + Gate 10 mobile DOM containment + opened Sankey drawer at 390px!
    await setViewport(cdp, 390, 844);
    await navigateAndWait(cdp, baseUrl);
    domOverflowIssues.push(...(await runDomOverflowAudit(cdp, 'mobile@390')));
    const mob = await cdp.eval(`(() => {
      const ovX = document.documentElement.scrollWidth - window.innerWidth;
      const maxBtnR = Math.max(...[...document.querySelectorAll('.explorer-bar .seg-btn')].map((b) => b.getBoundingClientRect().right));
      const courtTop = Math.min(...[...document.querySelectorAll('.hero-floors .court-svg')].map((s) => s.getBoundingClientRect().top));
      const deckVisible = getComputedStyle(document.querySelector('.hero-deck')).display !== 'none';
      const descVisible = getComputedStyle(document.querySelector('.role-key-desc')).display !== 'none';
      const scrollWrappers = document.querySelectorAll('.svg-scroll-x').length;
      return { ovX, maxBtnR: Number(maxBtnR.toFixed(1)), courtTop: Number(courtTop.toFixed(1)), deckVisible, descVisible, scrollWrappers };
    })()`);
    await screenshot(cdp, 'v6_mobile_390x844.png');

    // Open Sankey Big Ten drawer at 390px and verify ZERO page-width blowout!
    await cdp.eval(`(async () => {
      const svg = document.querySelector('svg[data-chart-type="sankey-flow"]');
      svg.closest('.chart-block').scrollIntoView({ behavior: 'instant', block: 'start' });
      svg.querySelector('[data-sankey-node="s2-b10"]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await new Promise((r) => setTimeout(r, 380));
      document.getElementById('sankey-conf-drawer')?.scrollIntoView({ behavior: 'instant', block: 'start' });
    })()`);
    await new Promise((r) => setTimeout(r, 120));
    const mobileSankeyOvX = await cdp.eval(`document.documentElement.scrollWidth - window.innerWidth`);
    await screenshot(cdp, 'v6_mobile_sankey_drawer_390.png');
    await cdp.eval(`document.querySelector('#sankey-conf-drawer .ghost-btn')?.click()`);
    await new Promise((r) => setTimeout(r, 260));

    // Capture mobile zero-scroll Mirror + verify strictly proportional bar lengths (zero clamping!) + Crunch Time!
    await cdp.eval(`document.querySelector('.mobile-mirror-wrap')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await new Promise((r) => setTimeout(r, 120));
    const mobileBarProp = await cdp.eval(`(() => {
      const bars = [...document.querySelectorAll('.mobile-mirror-bar[data-bar-val]')].map((el) => ({
        val: parseFloat(el.getAttribute('data-bar-val') || '0'),
        w: el.getBoundingClientRect().width,
      }));
      if (bars.length < 6) return { ok: false, reason: 'missing mobile bars' };
      const pxPerUnit = bars.map((b) => b.w / b.val);
      const minR = Math.min(...pxPerUnit);
      const maxR = Math.max(...pxPerUnit);
      const driftPct = ((maxR - minR) / maxR) * 100;
      return { ok: driftPct < 4.0, driftPct: Number(driftPct.toFixed(2)), bars };
    })()`);
    await screenshot(cdp, 'v6_mobile_mirror_390.png');
    await cdp.eval(`document.querySelector('#crunch-time .clutch-toolbar')?.scrollIntoView({ behavior: 'instant', block: 'start' })`);
    await new Promise((r) => setTimeout(r, 120));
    await screenshot(cdp, 'v6_mobile_clutch_390.png');

    if (domOverflowIssues.length > 0 || tabletSankeyOvX > 1 || mobileSankeyOvX > 1 || !mobileBarProp.ok) {
      fail(
        'Gate 10 (Site-Wide DOM Containment & Zero Child-Overflow)',
        JSON.stringify({ domOverflowIssues: domOverflowIssues.slice(0, 12), tabletSankeyOvX, mobileSankeyOvX, mobileBarProp }),
      );
    } else {
      pass(
        'Gate 10 (Site-Wide DOM Containment & Zero Child-Overflow)',
        `0 child-escape/scroll-overflow across default@1440, 4 active exchange tiles, 1085px, 1706px, mobile@390, opened Sankey drawer (768px ovX=${tabletSankeyOvX}px, 390px ovX=${mobileSankeyOvX}px) & mobile bar proportionality drift=${mobileBarProp.driftPct}%`,
      );
    }

    if (
      !alignOk ||
      !tearCheck.ok ||
      !sankeyUcfCheck.ok ||
      !iowaCheck.ok ||
      coverCheck.courtBottom > 720 ||
      coverCheck.colBottom > 720 ||
      mob.ovX > 1 ||
      mob.maxBtnR > 390 ||
      mob.courtTop > 760 ||
      !mob.deckVisible ||
      !mob.descVisible ||
      mob.scrollWrappers < 5
    ) {
      fail('Gate 5 (Responsive, Cover 1280x720, Drawers & Mobile)', JSON.stringify({ coverCheck, tearCheck, sankeyUcfCheck, iowaCheck, mob }));
    } else {
      pass(
        'Gate 5 (Layout, Cover 1280x720, Drawers & Mobile)',
        `0px VIEW drift, ratio=${widthHarmony.ratio}, square=${widthHarmony.sqRatio}:1, 1280x720 courtBottom=${coverCheck.courtBottom}px, Iowa border=${iowaCheck.borderW}px, mobile courtTop=${mob.courtTop}px (deck+defs visible, 0px ovX)`,
      );
    }

    // ===== GATE 0: Zero Runtime / Console / Network Errors =====
    if (runtimeErrors.length > 0 || consoleErrors.length > 0 || localNetFailures.length > 0) {
      fail('Gate 0 (Zero Runtime/Console/Network Errors)', JSON.stringify({ runtimeErrors, consoleErrors, localNetFailures }));
    } else {
      pass('Gate 0 (Zero Runtime/Console/Network Errors)', '0 uncaught exceptions, 0 console.error calls, 0 local asset failures');
    }

    cdp.close();
  } finally {
    chrome.kill('SIGKILL');
    server.close();
    try {
      fs.rmSync(PROFILE, { recursive: true, force: true });
    } catch {
      // best-effort temp profile cleanup
    }
  }

  const reportPath = path.join(OUT, 'benchmark_report.json');
  fs.writeFileSync(reportPath, JSON.stringify({ chrome: CHROME, outDir: OUT, gates: report }, null, 2));
  const failures = report.filter((r) => r.status === 'FAIL');
  if (failures.length > 0) {
    console.error(`\nBENCHMARK FAILED (${failures.length} failing gate(s)). Receipt: ${reportPath}`);
    process.exit(1);
  }
  console.log('\n======================================================');
  console.log(`ALL ${report.length} AUTOMATED DATAVIZ / SHARC / PARITY GATES PASSED!`);
  console.log(`Receipt: ${reportPath}`);
  console.log('======================================================');
}

main().catch((err) => {
  console.error('\nBENCHMARK ERROR:', err.message);
  process.exit(1);
});
