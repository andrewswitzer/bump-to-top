// The extension's own test: loads a copy of Bump to Top in a throwaway headless
// Edge, pointed at a stand-in Gmail page served here (the same Snooze button,
// menu, date box and kind of request as Gmail's), and checks what snooze time
// reaches the stand-in server: a bump, one Gmail holds back, two in a row, and
// the two warnings. Never touches the real Gmail.
// Usage, from the project folder: node tests/extension.mjs
import { spawn } from 'node:child_process';
import { copyFileSync, cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const browser = process.argv[2] || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const project = join(dirname(fileURLToPath(import.meta.url)), '..');

// A copy of the extension that runs on the stand-in page instead of Gmail
const ext = mkdtempSync(join(tmpdir(), 'bump-copy-'));
for (const f of ['manifest.json', 'content.js', 'content.css', 'page.js', 'report.html', 'report.js']) copyFileSync(join(project, f), join(ext, f));
cpSync(join(project, 'icons'), join(ext, 'icons'), { recursive: true });
writeFileSync(join(ext, 'manifest.json'), readFileSync(join(ext, 'manifest.json'), 'utf8').replaceAll('https://mail.google.com/*', 'http://127.0.0.1:8798/*'));
const PAGE_PORT = 8798, DEBUG_PORT = 9341;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- The stand-in Gmail: the same Snooze button, menu, box and request ----
const page = `<!doctype html><html><head><title>Stand-in Gmail</title><style>
  [role=button], li { display: inline-block; width: 20px; height: 20px; background: #ccc; margin: 0 12px; }
  ul { list-style: none; display: flex; } [hidden] { display: none !important; }
</style></head><body>
<div id="toolbar"><div role="button" data-tooltip="Snooze" aria-label="Snooze" id="snooze"></div></div>
<table><tr class="zA"><td><ul class="bqY"><li class="bqX brv" data-tooltip="Snooze" id="rowsnooze"></li></ul></td></tr></table>
<div role="menu" id="menu" hidden><div role="menuitem" id="pick"><div>Pick date &amp; time</div></div></div>
<div role="dialog" id="dialog" hidden><div>Pick date &amp; time</div>
  <input aria-label="Date" value="Dec 9, 2026"><input aria-label="Time" value="8:00 AM">
  <button>Cancel</button><button id="save">Save</button></div>
<script>
  window.sendDelay = 500; window.format = 'gmail';
  for (const b of [snooze, rowsnooze]) b.addEventListener('click', () => { menu.hidden = false; });
  pick.addEventListener('click', () => { menu.hidden = true; dialog.hidden = false; });
  save.addEventListener('click', () => {
    const d = new Date(dialog.querySelector('[aria-label=Date]').value);
    const [, h, m, ap] = dialog.querySelector('[aria-label=Time]').value.match(/(\\d+):(\\d+) (AM|PM)/);
    d.setHours((+h % 12) + (ap === 'PM' ? 12 : 0), +m, 0, 0);
    dialog.hidden = true;
    const ms = d.getTime();
    const parts = '[' + d.getFullYear() + ',' + (d.getMonth() + 1) + ',' + d.getDate() + ',[' + d.getHours() + ',' + d.getMinutes() + ',' + d.getSeconds() + ']';
    const body = window.format === 'gmail'
      ? '[null,[[[4,["thread-f:1",[null,[["msg-f:1","",null,' + (ms / 1000) + ',3,2,null,1,null,' + parts + ',null,null,' + ms + '],1]]]]]]]'
      : '{"snoozeUntil":"' + d.toISOString() + '"}';
    setTimeout(() => { const x = new XMLHttpRequest(); x.open('POST', '/sync/u/0/i/s?c=1'); x.send(body); }, window.sendDelay);
  });
</script></body></html>`;

const received = [];
const server = http.createServer((req, res) => {
  if (req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => { received.push({ at: Date.now(), body }); res.end('ok'); });
    return;
  }
  res.setHeader('Content-Type', 'text/html');
  res.end(page);
});
await new Promise((r) => server.listen(PAGE_PORT, '127.0.0.1', r));

// ---- The browser, with the extension loaded ----
const profile = mkdtempSync(join(tmpdir(), 'bump-ext-'));
const proc = spawn(browser, [
  '--headless=new', `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`,
  `--load-extension=${ext}`, `--disable-extensions-except=${ext}`,
  '--no-first-run', '--no-default-browser-check', 'about:blank',
], { stdio: 'ignore' });

let failures = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failures++; };

try {
  for (let i = 0; i < 50; i++) {
    try { await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`); break; } catch { await sleep(200); }
  }
  const target = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/new?http://127.0.0.1:${PAGE_PORT}/`, { method: 'PUT' })).json();
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let n = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const cdp = (method, params = {}) => new Promise((r) => { const i = ++n; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const js = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  // A real mouse click, as the user's, on the nth Bump button
  const clickBump = async (nth) => {
    const [x, y] = await js(`(() => { const r = document.querySelectorAll('.bump-btn')[${nth}].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    for (const type of ['mousePressed', 'mouseReleased']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  };
  // How far past the moment it arrived the snooze ends, in seconds
  const ahead = (r) => {
    const s = r.body.match(/"",null,(\d+),3,2/);
    return s ? (Number(s[1]) * 1000 - r.at) / 1000 : null;
  };
  const toast = () => js(`[...document.querySelectorAll('.bump-toast')].map(t => t.textContent).join(' | ')`);
  const waitReceived = async (count, ms) => { const s = Date.now(); while (received.length < count && Date.now() - s < ms) await sleep(100); };

  await sleep(1500);
  check(await js(`document.documentElement.getAttribute('data-bump-quick')`) === 'ready', 'page.js runs in the page (data-bump-quick is set)');
  check(await js(`document.querySelectorAll('.bump-btn').length`) === 2, 'content.js put a Bump button after both Snooze buttons (toolbar and row)');

  // A: a normal bump from the toolbar
  await clickBump(0);
  await waitReceived(1, 10000);
  const a = received[0] && ahead(received[0]);
  check(a !== null && a > 1.5 && a < 4.5, `toolbar bump: the snooze sent ends ${a?.toFixed(1)}s after it arrives (want 2 to 4)`);
  await sleep(1500);
  check(!(await toast()), 'no warning message after a quick bump');
  check(!(await js(`[...document.documentElement.attributes].some(a => a.name.startsWith('data-bump-ask-') || a.name.startsWith('data-bump-done-'))`)), 'its notes on <html> are cleared afterwards');

  // B: Gmail holds the snooze back 8 seconds before sending
  await js('window.sendDelay = 8000');
  await clickBump(1);
  await waitReceived(2, 15000);
  const b = received[1] && ahead(received[1]);
  check(b !== null && b > 1.5 && b < 4.5, `row bump held back 8s: still ends ${b?.toFixed(1)}s after it arrives`);

  // C: two bumps in a row, the second while the first is still waiting to go out
  await js('window.sendDelay = 2000');
  await clickBump(0);
  await sleep(600);
  await clickBump(1);
  await waitReceived(4, 10000);
  const c = received.slice(2, 4).map(ahead);
  check(c.length === 2 && c.every((x) => x !== null && x > 1.5 && x < 4.5), `two bumps in a row: both end soon after they arrive (${c.map((x) => x?.toFixed(1)).join('s, ')}s)`);
  await sleep(1000);
  check(!(await toast()), 'no warning message after those');
  check(!(await js(`[...document.documentElement.attributes].some(a => a.name.startsWith('data-bump-ask-'))`)), 'and no bump is left waiting (which would warn 30 seconds later)');

  // D: page.js not there: the message says so straight away
  await js(`document.documentElement.removeAttribute('data-bump-quick'); window.sendDelay = 500`);
  await clickBump(0);
  await sleep(1200);
  const d = await toast();
  check(/quick part isn't running/.test(d), `without page.js, it says so: "${d}"`);
  await waitReceived(5, 5000);
  const dAhead = received[4] && ahead(received[4]);
  check(dAhead !== null && dAhead > 25, `and that one goes out as a plain snooze, ending ${dAhead?.toFixed(0)}s after it arrives`);
  await js(`document.documentElement.setAttribute('data-bump-quick', 'ready'); document.querySelectorAll('.bump-toast').forEach(t => t.remove())`);

  // E: Gmail sends the time some other way: after 30 seconds, it says so
  await js(`window.format = 'other'; document.querySelectorAll('.bump-toast').forEach(t => t.remove())`);
  await clickBump(0);
  await sleep(5000);
  check(!(await toast()), 'no message yet 5 seconds in, while Gmail may still be holding it');
  await sleep(26500);
  const e = await toast();
  check(/plain snooze/.test(e) && /Gmail may have changed/.test(e), `if Gmail changes its request, it says so: "${e}"`);

  ws.close();
} finally {
  proc.kill();
  server.close();
  console.log(failures ? `${failures} failed` : 'All passed');
  process.exitCode = failures ? 1 : 0;
}
