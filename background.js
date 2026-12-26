const openPastePage = () => chrome.tabs.create({ url: 'paste.html' });

async function openReader(tab) {
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['reader.js'] });
  } catch {
    // Chrome does not let add-ons touch some pages (its own settings, the web store).
    openPastePage();
  }
}

// The Kokoro voice lives in a hidden page, started only when it is needed.
let starting = null;
async function startVoice() {
  if (await chrome.offscreen.hasDocument()) return;
  starting ??= chrome.offscreen
    .createDocument({
      url: 'voice/player.html',
      reasons: ['WORKERS', 'AUDIO_PLAYBACK'],
      justification: 'Makes and plays the read-aloud voice on this computer.',
    })
    .finally(() => {
      starting = null;
    });
  await starting;
}

chrome.action.onClicked.addListener(openReader);
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message === 'paste') openPastePage();
  if (message !== 'kokoro') return undefined;
  startVoice().then(() => reply(true), () => reply(false));
  return true; // the answer comes later
});
