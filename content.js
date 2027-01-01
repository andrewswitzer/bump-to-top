// Bump to Top, for Gmail.
//
// Gmail has no "move to top" action, but a snoozed thread comes back to the
// top of the inbox when its snooze ends. So the Bump button snoozes the
// thread through Gmail's own "Pick date & time" snooze, and page.js cuts the
// snooze down to about 3 seconds as Gmail sends it to its server.
//
// That takes 4 or 5 seconds in all. Meanwhile, a still picture of the thread
// stands at the top of the inbox, so the bump looks instant.

// The box only takes whole minutes, so this picks the next whole minute at
// least this far ahead. If page.js can't shorten it, that's when the thread
// comes back: 30 to 90 seconds after the click.
const LEAD_SECONDS = 30;

// An arrow pointing up to a line. Built node by node, because Gmail refuses
// innerHTML (it enforces Trusted Types).
function makeIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('fill', 'currentColor');
  path.setAttribute('d', 'M8 11h3v10h2V11h3l-4-4-4 4zM4 3v2h16V3H4z');
  svg.append(path);
  return svg;
}

// ---- Putting a Bump button after every Snooze button --------------------
// Two kinds of Snooze button: the toolbar's (with threads ticked, or one
// open), and the clock among the icons that show when you hover over a row.

// In an email that was just opened, the toolbar's has only a title. Gmail turns
// it into data-tooltip when the mouse first goes over it.
const SNOOZE = ['[role="button"][data-tooltip="Snooze"]', '[role="button"][title="Snooze"]', 'li[data-tooltip="Snooze"]'].join();

function addButtons() {
  for (const snooze of document.querySelectorAll(SNOOZE)) {
    if (snooze.nextElementSibling?.classList.contains('bump-btn')) continue;
    snooze.after(makeButton(snooze.tagName === 'LI'));
  }
}

function makeButton(inRow) {
  const btn = document.createElement(inRow ? 'li' : 'div');
  btn.className = inRow ? 'bump-btn bump-row' : 'bump-btn';
  btn.setAttribute('role', 'button');
  btn.setAttribute('tabindex', '0');
  btn.setAttribute('aria-label', 'Bump to top');
  btn.setAttribute('data-tooltip', 'Bump to top');
  btn.append(makeIcon());
  // The Snooze button right before this one is the one to drive.
  const go = () => bump(btn.previousElementSibling);
  // In a row, a click must not reach the row, or Gmail opens the thread.
  for (const type of ['mousedown', 'mouseup']) {
    btn.addEventListener(type, (e) => e.stopPropagation());
  }
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    go();
  });
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      go();
    }
  });
  return btn;
}

// Gmail redraws its toolbars as you move around, so keep checking.
let queued = false;
new MutationObserver(() => {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    addButtons();
  });
}).observe(document.body, { childList: true, subtree: true });
addButtons();

// ---- Doing the bump ------------------------------------------------------

// This script and page.js talk through attributes on the page's <html> tag,
// the one thing both can see (page.js says which).
const html = document.documentElement;

let busy = false;

async function bump(snooze) {
  if (busy) return;
  // Updating or reloading Bump to Top in chrome://extensions cuts off the copy
  // already running in an open tab, and Chrome doesn't put the new one there.
  if (!chrome.runtime?.id) {
    toast('Bump to Top was updated since this Gmail tab opened. Reload the tab, then bump again.');
    return;
  }
  busy = true;
  html.setAttribute('data-bump-busy', ''); // hides the menu and the box (content.css)
  let preview;
  const id = Math.random().toString(36).slice(2, 10);
  const ask = `data-bump-ask-${id}`;
  const done = `data-bump-done-${id}`;
  let when;
  try {
    const rows = rowsOf(snooze); // before the click, which can untick them
    click(snooze);
    preview = showPreview(rows);
    const pick = await waitFor(
      () => visibleWithText('Pick date & time').find((el) => !el.closest('[role="dialog"]')),
      'the "Pick date & time" option in the Snooze menu',
      8000 // Gmail can still be loading its menu
    );
    click(pick.closest('[role="menuitem"]') || pick);

    const dialog = await waitFor(
      () => visibleWithText('Pick date & time').map((el) => el.closest('[role="dialog"]')).find(Boolean),
      'the "Pick date & time" box'
    );

    when = snoozeEnd();
    const dateInput = dialog.querySelector('input[aria-label="Date"]');
    const timeInput = dialog.querySelector('input[aria-label="Time"]');
    if (!timeInput || !dateInput) throw new Error("couldn't find the date and time boxes");
    setValue(dateInput, formatDate(when));
    setValue(timeInput, formatTime(when));

    const save = [...dialog.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save');
    if (!save) throw new Error("couldn't find the Save button");
    // Tell page.js which time to look for in the request Save sends.
    html.setAttribute(ask, String(when.getTime()));
    click(save);

    // If Gmail didn't like the time, the box stays open.
    await waitFor(() => !isVisible(dialog), 'the box closing after Save');
  } catch (err) {
    html.removeAttribute(ask);
    preview?.remove();
    toast(`Bump didn't work: ${err.message}.`, true);
    return;
  } finally {
    html.removeAttribute('data-bump-busy');
    busy = false; // the next bump can start while this one goes out
  }

  const running = html.hasAttribute('data-bump-quick');
  if (!running) {
    html.removeAttribute(ask);
    preview?.remove();
    toast(`Bump to Top's quick part isn't running in this tab, so this one is a plain snooze, back at ${formatTime(when)}. Reload the tab to make bumps quick again.`);
    return;
  }

  // Gmail usually sends the snooze within a second or two. But sometimes,
  // mostly in a tab that just opened, it holds it for a minute or more, until
  // something makes it sync. Its own Refresh button does.
  const sent = (ms) => waitFor(() => html.getAttribute(done), 'page.js', ms).then(() => true, () => false);
  let quick = false;
  for (const ms of [1000, 4000, 10000, 15000]) {
    quick = await sent(ms);
    if (quick) break;
    refresh();
  }
  if (!quick) {
    preview?.remove();
    toast(`Gmail is slow to send this one, so it may only be back around ${formatTime(when)}. If it keeps happening, Gmail may have changed.`, true);
    // It can still go out late, and then page.js can still make it quick.
    await sent(90000);
  }
  html.removeAttribute(ask);
  html.removeAttribute(done);
  // The real thread should be back by now. If not, stop pretending it is.
  if (quick) setTimeout(() => preview?.remove(), 15000);
}

function refresh() {
  const button = [...document.querySelectorAll('[role="button"][data-tooltip="Refresh"], [role="button"][title="Refresh"]')].find(isVisible);
  if (!button) return;
  click(button);
  button.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, view: window })); // or it stays lit
}

// ---- Making it look instant ----------------------------------------------

// The inbox rows a Snooze button is for: its own row, or the ticked ones.
function rowsOf(snooze) {
  const own = snooze.closest('tr.zA');
  if (own) return [own];
  return [...document.querySelectorAll('tr.zA')]
    .filter((row) => isVisible(row) && row.querySelector('[role="checkbox"][aria-checked="true"]'));
}

const threadId = (row) => row.querySelector('[data-legacy-thread-id]')?.getAttribute('data-legacy-thread-id');

// Puts a picture of the rows above the inbox's list, and hides the real ones,
// until Gmail has taken each one away and brought it back. It's only a
// picture: nothing in it can be clicked. Only on the inbox's first page,
// because that's where the thread comes back.
function showPreview(rows) {
  const startHash = location.hash;
  if (!/^(#inbox)?$/.test(startHash) || !rows.length || !rows.every(threadId)) return null;
  const table = rows[0].closest('table');
  // The block around Gmail's list. The picture goes before all of it: anything
  // added right next to the table stops Gmail from updating the list.
  const list = table.closest('.ae4');
  if (!list) return null;
  const picture = table.cloneNode(false);
  const cols = table.querySelector('colgroup');
  if (cols) picture.append(cols.cloneNode(true));
  const body = document.createElement('tbody');
  picture.append(body);

  const waiting = rows.map((row) => {
    const copy = row.cloneNode(true);
    copy.classList.remove('x7', 'aqw'); // Gmail's looks for "ticked" and "mouse over it"
    body.append(copy);
    return { id: threadId(row), row, copy, left: false };
  });
  // Without these, neither Gmail nor this script takes it for real rows.
  for (const el of [picture, ...picture.querySelectorAll('*')]) {
    for (const { name } of [...el.attributes]) {
      if (/^(id|role|tabindex|draggable|js.*|aria-.*|data-.*)$/.test(name)) el.removeAttribute(name);
    }
  }
  const box = document.createElement('div');
  box.className = 'bump-preview';
  box.setAttribute('aria-hidden', 'true');
  box.append(picture);
  // The newest bump goes above the ones still on their way
  (list.parentElement.querySelector(':scope > .bump-preview') || list).before(box);
  for (const { row } of waiting) row.setAttribute('data-bump-moving', '');

  let over = false;
  const remove = () => {
    over = true;
    box.remove();
    for (const { row } of waiting) row.removeAttribute('data-bump-moving');
  };
  // Checked before each repaint, so a thread is never seen twice or not at all
  const check = () => {
    if (over) return;
    const listed = new Map([...document.querySelectorAll('tr.zA')].map((row) => [threadId(row), row]));
    for (const w of [...waiting]) {
      const now = listed.get(w.id);
      if (!now) {
        w.left = true;
        w.row.removeAttribute('data-bump-moving'); // Gmail may use the row again for another thread
      } else if (w.left) {
        w.copy.remove();
        waiting.splice(waiting.indexOf(w), 1);
      }
    }
    if (!waiting.length || !box.isConnected || location.hash !== startHash) remove();
    else requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
  return { remove };
}

function snoozeEnd() {
  const when = new Date(Date.now() + LEAD_SECONDS * 1000);
  when.setSeconds(0, 0);
  when.setMinutes(when.getMinutes() + 1);
  // Not a minute another bump still going out has picked: page.js tells
  // bumps apart by their time, and one request mustn't use up both.
  const taken = [...html.attributes].filter((a) => a.name.startsWith('data-bump-ask-')).map((a) => a.value);
  while (taken.includes(String(when.getTime()))) when.setMinutes(when.getMinutes() + 1);
  return when;
}

// Gmail's box shows dates like "Dec 8, 2026" and times like "8:01 PM".
// Chrome puts a narrow no-break space before AM/PM, which Gmail may not read.
function formatDate(d) {
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
function formatTime(d) {
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, ' ');
}

// ---- Small helpers -------------------------------------------------------

function isVisible(el) {
  return el.isConnected && el.getClientRects().length > 0;
}

// Visible elements whose own text is exactly `text`.
function visibleWithText(text, root = document) {
  const found = document.evaluate(
    `.//*[normalize-space(text())=${JSON.stringify(text)}]`,
    root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null
  );
  const out = [];
  for (let i = 0; i < found.snapshotLength; i++) {
    const el = found.snapshotItem(i);
    if (isVisible(el)) out.push(el);
  }
  return out;
}

// Gmail listens for the whole press, not just "click".
function click(el) {
  const r = el.getBoundingClientRect();
  const at = { bubbles: true, cancelable: true, view: window, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
  for (const type of ['mouseover', 'mousedown', 'mouseup', 'click']) {
    el.dispatchEvent(new MouseEvent(type, at));
  }
}

function setValue(input, value) {
  input.focus();
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  input.blur();
}

function waitFor(find, what, timeout = 3000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      const found = find();
      if (found) return resolve(found);
      if (Date.now() - start > timeout) return reject(new Error(`couldn't find ${what}`));
      setTimeout(tick, 50);
    };
    tick();
  });
}

// With `report`, the message ends in a link to a new GitHub issue. Nothing is
// sent unless the user writes and submits it there.
function toast(message, report = false) {
  const el = document.createElement('div');
  el.className = 'bump-toast';
  el.textContent = message;
  if (report) {
    const link = document.createElement('a');
    link.textContent = 'Report it on GitHub';
    link.title = 'Issues are public. Leave out anything private from your email.';
    link.target = '_blank';
    link.rel = 'noopener';
    link.href = `https://github.com/andrewswitzer/bump-to-top/issues/new?body=${encodeURIComponent(`Bump to Top ${chrome.runtime.getManifest().version}\n\n${message}\n\n(Issues are public. Leave out anything private from your email.)`)}`;
    el.append(' ', link);
  }
  document.body.append(el);
  setTimeout(() => el.remove(), 12000);
}
