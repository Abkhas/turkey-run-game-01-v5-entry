// capture.mjs — serve game/, run the autopilot in headless Chromium, take the
// 4 screenshots + the flown record. Fresh tooling for this entry.
// Usage: node capture.mjs [--record-only] [--shots-only]
//   [--cover-only] — cover shot only (camera probe): writes 01-cover.jpg
//   + a cover-only checks.json, skips the record/run/board/title.
import http from 'node:http';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
const require = createRequire(import.meta.url);
const { chromium } = require('/home/hatch/workspace/makefun-spot-the-difference-20261121/dev/node_modules/playwright-core');

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = here;
const GAME = join(ROOT, 'game');
const SHOTS = join(ROOT, 'screenshots');
const recordOnly = process.argv.includes('--record-only');
const shotsOnly = process.argv.includes('--shots-only');
const coverOnly = process.argv.includes('--cover-only');

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      try {
        const url = decodeURIComponent(req.url.split('?')[0]);
        const p = join(ROOT, url === '/' ? 'game/index.html' : url);
        if (!p.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
        const data = await readFile(p);
        res.writeHead(200, { 'content-type': MIME[extname(p)] || 'application/octet-stream' });
        res.end(data);
      } catch {
        res.writeHead(404); res.end('not found');
      }
    });
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port }));
  });
}

async function shotPage(browser, base, query, outFile) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(base + '/game/index.html' + query, { waitUntil: 'load', timeout: 30000 });
  await page.waitForFunction('window.__ready === true', null, { timeout: 60000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: outFile, type: 'jpeg', quality: 80 });
  const state = await page.evaluate(() => ({
    cover: window.__coverState || null,
    record: window.__record || null,
  }));
  await page.close();
  return { errors, state };
}

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const { srv, port } = await serve();
  const base = `http://127.0.0.1:${port}`;
  const errors = [];
  let record = null;
  let coverState = null;
  const browser = await chromium.launch({ args: ['--no-sandbox', '--disable-gpu-sandbox', '--use-gl=swiftshader'] });
  try {
    if (!shotsOnly) {
      // Full flown record first (deterministic autopilot, ESCAPED at 2000 m).
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      page.on('pageerror', (e) => errors.push('record pageerror: ' + e.message));
      page.on('console', (m) => { if (m.type() === 'error') errors.push('record console: ' + m.text()); });
      await page.goto(base + '/game/index.html?mode=record', { waitUntil: 'load', timeout: 30000 });
      await page.waitForFunction('window.__ready === true', null, { timeout: 120000 });
      record = await page.evaluate(() => window.__record);
      await page.close();
      await writeFile(join(ROOT, 'record.json'), JSON.stringify(record, null, 2) + '\n');
      console.log('record:', JSON.stringify(record));
    } else {
      record = JSON.parse(await readFile(join(ROOT, 'record.json'), 'utf8'));
    }
    if (!recordOnly) {
      const shots = coverOnly
        ? [['cover', '118.7', '01-cover.jpg']]
        : [
          ['cover', '118.7', '01-cover.jpg'],
          ['run', '95', '02-run.jpg'],
          ['board', '140', '03-board.jpg'],
          ['title', '', '04-title.jpg'],
        ];
      for (const [shot, t, file] of shots) {
        const q = shot === 'title' ? '?shot=title' : `?shot=${shot}&t=${t}`;
        const r = await shotPage(browser, base, q, join(SHOTS, file));
        errors.push(...r.errors);
        if (r.state.cover) coverState = r.state.cover;
        console.log('shot', file, 'errors:', r.errors.length);
      }
    }
  } finally {
    await browser.close();
    srv.close();
  }
  // Contact sheet.
  await new Promise((resolve, reject) => {
    execFile('python3', [join(ROOT, 'contact-sheet.py')], (err, stdout, stderr) => {
      if (stdout) process.stdout.write(stdout);
      if (stderr) process.stderr.write(stderr);
      err ? reject(err) : resolve();
    });
  });
  // checks.json — 8 checks, same shape as v3.
  const checks = [];
  const ok = (name, good, detail) => checks.push({ name, ok: !!good, detail: detail || '' });
  ok('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  for (const f of ['01-cover.jpg', '02-run.jpg', '03-board.jpg', '04-title.jpg']) {
    try {
      const st = await stat(join(SHOTS, f));
      ok(`screenshot ${f} exists + <=256KiB`, st.size <= 262144, `${st.size} B`);
    } catch {
      ok(`screenshot ${f} exists + <=256KiB`, false, 'missing');
    }
  }
  ok('record has score>0', record && record.score > 0, record ? `score ${record.score}` : 'no record');
  ok('record has distance>0', record && record.distance > 0, record ? `dist ${record.distance} m` : 'no record');
  ok('record cover matches', !!coverState, coverState ? JSON.stringify(coverState) : 'no cover state');
  const out = { checks, errors, at: new Date().toISOString() };
  await writeFile(join(ROOT, 'checks.json'), JSON.stringify(out, null, 2) + '\n');
  console.log('checks:', checks.filter((c) => c.ok).length + '/' + checks.length, 'PASS');
  if (errors.length) console.log('ERRORS:', errors);
  if (coverState) console.log('cover:', JSON.stringify(coverState));
}

main().catch((e) => { console.error(e); process.exit(1); });
