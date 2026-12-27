// Bump to Top: the part that runs inside Gmail's own page.
//
// Gmail's snooze box only takes whole minutes, and at least the next one.
// But the request Gmail sends to its server carries the snooze time down to
// the second, and the server goes by that. So while a bump is saving, this
// script finds the time content.js picked in that request and swaps in a
// time LEAD_MS from now. The thread comes back a few seconds later.
//
// Why 3 seconds and not less: the server takes 1.5 to 2 seconds to take the
// snooze in, and one whose time has passed by then is dropped: the thread
// doesn't move. (At 1 second, 1.1.0 sometimes lost bumps that way.)
//
// If Gmail ever changes that request and the time isn't found, nothing is
// changed, and the bump takes a minute or so, as a normal snooze.
//
// This script and content.js, which runs walled off from Gmail's page, talk
// through attributes on the page's <html> tag, the one thing both can see:
//   data-bump-quick        this script is running
//   data-bump-ask-<id>     the time a bump picked, while it's going out
//   data-bump-done-<id>    the time this script changed it to
//
// Wrapped in a function so none of these names land among Gmail's own.
(() => {
  const LEAD_MS = 3000;
  const html = document.documentElement;
  html.setAttribute('data-bump-quick', 'ready');

  const realSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.send = function (body) {
    if (typeof body === 'string') body = quicken(body);
    return realSend.call(this, body);
  };

  // Every bump whose picked time is in this request: Gmail can send two
  // snoozes together when it has held them back.
  function quicken(body) {
    const asks = [...html.attributes]
      .filter((a) => a.name.startsWith('data-bump-ask-') && body.includes(a.value))
      .map((a) => ({ name: a.name, value: a.value }));
    if (!asks.length) return body;
    const toMs = Math.ceil((Date.now() + LEAD_MS) / 1000) * 1000;
    for (const { name, value } of asks) {
      body = moveSnooze(body, Number(value), toMs);
      html.removeAttribute(name);
      html.setAttribute(name.replace('-ask-', '-done-'), String(toMs));
    }
    return body;
  }

  // Gmail sends the snooze time three ways: in milliseconds, in seconds, and
  // as [year, month, day, [hour, minute, second]] in local time.
  function moveSnooze(body, fromMs, toMs) {
    return body
      .split(String(fromMs)).join(String(toMs))
      .split(`,${fromMs / 1000},`).join(`,${toMs / 1000},`)
      .split(dateParts(new Date(fromMs))).join(dateParts(new Date(toMs)));
  }

  function dateParts(d) {
    return `[${d.getFullYear()},${d.getMonth() + 1},${d.getDate()},[${d.getHours()},${d.getMinutes()},${d.getSeconds()}]`;
  }
})();
