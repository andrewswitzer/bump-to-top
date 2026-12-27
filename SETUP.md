# Setup: Bump to Top

This file is written for Claude Code. If you are a person, read README.md instead.

The person you are working with asked you to set up this Chrome extension. It adds a Bump to top button to Gmail. Read this whole file first.

## What setup changes, and nothing else

1. A folder with the extension's files, in a place that will stay. Chrome reads the extension from it every time it starts.
2. The extension itself, which the person loads in Chrome. You can't do that part for them: Chrome doesn't let a program do it.

## Rules

- Tell the person what will change, and wait for their yes.
- Install nothing else. Nothing here needs administrator rights.
- Don't open their Gmail or click in it. They try the button themselves.

## Steps

1. Read `manifest.json`, `content.js`, `page.js` and `report.js`, and tell the person in a few plain sentences what the extension can see and do. It runs only on mail.google.com and sends nothing anywhere. If the code doesn't match that, stop and say so.
2. If this folder is in a downloads or temporary folder, ask where to keep it, and move it there. Suggest a folder named `Bump to Top` in their Documents.
3. Give them the folder's full path, and these steps:
   1. In Chrome, open `chrome://extensions` and turn on **Developer mode** (top right).
   2. Click **Load unpacked** and pick that folder, the one with `manifest.json` in it.
   3. Reload every Gmail tab that is open.
4. Ask them to try it: hover over a thread that is not at the top, and click the arrow right after the Snooze clock. The Snooze menu flashes, and the thread comes back on top, marked "Snoozed", usually within about 5 seconds.

It should also work in Edge (`edge://extensions`), which its test runs in. Its test with Node 22, `node tests/extension.mjs`, is optional and never touches Gmail.

## If it doesn't work

- No arrow: the Gmail tab wasn't reloaded, or Gmail isn't in English.
- A dark message in the bottom left says which step failed. Gmail may have changed. Offer to look at `content.js` with them.
- It takes a minute: reload the Gmail tab. If it still does, Gmail may have changed the request `page.js` edits.

## What to tell the person at the end

- Where the folder is, and that moving or deleting it breaks the extension.
- To remove it: click **Remove** on its card in `chrome://extensions`, then delete the folder.
