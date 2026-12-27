// Bump to Top, for Gmail.
//
// Gmail has no "move to top" action, but a snoozed thread comes back to the
// top of the inbox when its snooze ends. So the Bump button snoozes the
// thread through Gmail's own "Pick date & time" snooze, and page.js cuts the
// snooze down to about 3 seconds as Gmail sends it to its server.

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

function addButtons() {
  for (const snooze of document.querySelectorAll('[role="button"][data-tooltip="Snooze"], li[data-tooltip="Snooze"]')) {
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
  const id = Math.random().toString(36).slice(2, 10);
  const ask = `data-bump-ask-${id}`;
  const done = `data-bump-done-${id}`;
  let when;
  try {
    click(snooze);
    const pick = await waitFor(
      () => visibleWithText('Pick date & time').find((el) => !el.closest('[role="dialog"]')),
      'the "Pick date & time" option in the Snooze menu'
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
    toast(`Bump didn't work: ${err.message}.`);
    return;
  } finally {
    busy = false; // the next bump can start while this one goes out
  }

  // Gmail usually sends the snooze within a second or two, but it can hold
  // it behind its other requests for longer. Past 30 seconds, nothing is
  // touched, so a snooze of your own never is.
  const running = html.hasAttribute('data-bump-quick');
  const quick = running && await waitFor(() => html.getAttribute(done), 'page.js', 30000).then(() => true, () => false);
  html.removeAttribute(ask);
  html.removeAttribute(done);
  if (!running) {
    toast(`Bump to Top's quick part isn't running in this tab, so this one is a plain snooze, back at ${formatTime(when)}. Reload the tab to make bumps quick again.`);
  } else if (!quick) {
    toast(`Gmail sent this one as a plain snooze, so it's back at ${formatTime(when)}. If it keeps happening, report it from Bump to Top's icon: Gmail may have changed.`);
  }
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

function toast(message) {
  const el = document.createElement('div');
  el.className = 'bump-toast';
  el.textContent = message;
  document.body.append(el);
  setTimeout(() => el.remove(), 12000);
}
