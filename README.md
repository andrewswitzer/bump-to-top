# Bump to Top, for Gmail

A Chrome extension that adds a **Bump to top** button to Gmail. Click it, and an old thread is back at the top of your inbox.

![Gmail's toolbar, with the Bump button right after Snooze](images/toolbar.png)

This is an independent project. Google did not make it and is not responsible for it. Gmail is a trademark of Google LLC.

The button is right after Snooze, in two places:

- the toolbar, for the threads you ticked or the thread you have open
- the icons that show when you hover over a thread, for that one thread

## Install

If you use Claude Code, open it in this folder and say **Read SETUP.md and set this up for me.** It walks you through it. By hand:

1. On this page, press **Code**, then **Download ZIP**. Unzip it into a folder that will stay where it is. Chrome reads the extension from there every time it starts.
2. In Chrome, go to `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the folder that has `manifest.json` in it.
4. Reload every Gmail tab you have open.

To update, replace the files in that folder, click the reload arrow on the extension's card in `chrome://extensions`, and reload every Gmail tab. To remove it, click **Remove** on the card and delete the folder.

## Privacy

The extension runs only on `mail.google.com`. It has no server, collects nothing, and sends nothing anywhere. The only thing it changes is the time in the snooze that Gmail itself sends to Google when you click Bump. The full policy is in [PRIVACY.md](PRIVACY.md).

## How it works

Gmail has no "move to top". It does have snooze: when a snooze ends, the thread comes back to the top of the inbox, tagged "Snoozed".

So Bump clicks through Gmail's own Snooze, then Pick date & time, for you (`content.js`), and keeps the menu and the date box out of sight while it does.

That box takes whole minutes only. The request Gmail then sends carries the time to the second, so `page.js` finds the time Bump picked in that request and changes it to 3 seconds from now. Gmail's server needs 1.5 to 2 seconds to take in a snooze, and drops one that has already ended by then.

All that takes 4 or 5 seconds. Until then, a still picture of the thread stands at the top of the inbox's first page, so the bump looks instant. You can't click the picture. The real thread takes its place when Gmail brings it back.

Gmail sometimes holds a snooze for a minute or more before sending it, mostly in a tab that just opened. If it hasn't gone out after a second, Bump clicks Gmail's Refresh button, which makes Gmail send it.

If Gmail changes that request and the time can't be found, `page.js` changes nothing. Bump is then a plain snooze, the thread comes back within 30 to 90 seconds, and a message says so.

## Limits

- Gmail must be in English. The extension looks for the words "Snooze", "Pick date & time" and "Save".
- It works through Gmail's own screens and a request that Google doesn't document, so a change to Gmail can break it. When a step fails, a dark message in the bottom left says which one.
- The thread keeps Gmail's "Snoozed" tag.

## Test

`node tests/extension.mjs` (Node 22 or newer) loads the extension in a throwaway headless Edge, on a stand-in Gmail page, and checks the snooze time each kind of bump sends. It never touches the real Gmail. To use another Chromium browser, add its path to the command. Chrome itself no longer loads an extension from the command line.

## Package for the Chrome Web Store

`git archive --format=zip -o bump-to-top-store.zip HEAD manifest.json content.js content.css page.js icons LICENSE`

## Reporting a problem

When a bump fails, the message in the bottom left has a link to report it. You can also [open an issue](https://github.com/andrewswitzer/bump-to-top/issues/new) here. Issues are public, so leave out anything private from your email.

I made this with Claude Code for my own use and am sharing it as it is. I may not get to every request.
