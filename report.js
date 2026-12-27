// The box behind the extension's icon in Chrome's toolbar: a link to report an
// issue on GitHub, with this version filled in. Nothing is sent by itself.
const version = chrome.runtime.getManifest().version;
document.getElementById('version').textContent = version;
document.getElementById('report').href =
  `https://github.com/eliyahuswitzer/bump-to-top/issues/new?body=${encodeURIComponent(`Bump to Top ${version}\n\n`)}`;
