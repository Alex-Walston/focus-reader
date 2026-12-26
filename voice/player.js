// A hidden page that owns the voice: it keeps the model ready, plays the sound, and reports each word.
const RATE = 24000;
const REST = 4 * 60 * 1000; // close after this long without speaking, to give the memory back

let worker = null;
let loading = null;
let nextId = 0;
const waiting = new Map(); // id -> { resolve, reject }
const cache = new Map(); // sentence -> promise of its sound
let busy = false;
let queue = []; // sentences to make, most urgent first
let audio = null;
let playing = null; // { port, id, source, timer }
let rest = 0;

function restLater() {
  clearTimeout(rest);
  rest = setTimeout(() => (playing ? restLater() : window.close()), REST);
}

function load() {
  loading ??= new Promise((resolve, reject) => {
    worker = new Worker('worker.mjs', { type: 'module' });
    worker.onerror = (e) => reject(new Error(e.message || 'The voice engine did not start.'));
    worker.onmessage = ({ data }) => {
      if (data.type === 'loaded') resolve(data.took);
      else if (data.id === undefined) reject(new Error(data.message));
      else {
        const job = waiting.get(data.id);
        waiting.delete(data.id);
        if (data.type === 'failed') job?.reject(new Error(data.message));
        else job?.resolve(data);
      }
    };
    worker.postMessage({ type: 'load' });
  });
  return loading;
}

function ask(message) {
  return new Promise((resolve, reject) => {
    nextId += 1;
    waiting.set(nextId, { resolve, reject });
    worker.postMessage({ ...message, id: nextId });
  });
}

const keyOf = (item) => JSON.stringify([item.words, item.voice, item.speed]);

async function work() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const job = queue.shift();
    try {
      await load();
      job.resolve(await ask({ type: 'make', ...job.item }));
    } catch (error) {
      cache.delete(job.key);
      job.reject(error);
    }
  }
  busy = false;
}

// Gets the sound for a sentence, making it only once. Urgent ones go to the front of the line.
function get(item, urgent) {
  const key = keyOf(item);
  if (cache.has(key)) {
    const spot = queue.findIndex((job) => job.key === key);
    if (urgent && spot > 0) queue.unshift(...queue.splice(spot, 1));
    return cache.get(key);
  }
  const promise = new Promise((resolve, reject) => {
    const job = { key, item, resolve, reject };
    if (urgent) queue.unshift(job);
    else queue.push(job);
  });
  promise.catch(() => {});
  cache.set(key, promise);
  while (cache.size > 12) cache.delete(cache.keys().next().value);
  work();
  return promise;
}

function stop(tell) {
  if (!playing) return;
  const old = playing;
  playing = null;
  clearInterval(old.timer);
  if (old.source) {
    old.source.onended = null;
    old.source.stop();
  }
  if (tell) old.port.postMessage({ type: 'stopped', id: old.id });
}

async function speak(port, { id, item, next = [], volume = 1 }) {
  stop(playing?.port !== port);
  const mine = { port, id };
  playing = mine;
  // Anything still waiting is for an old spot in the text.
  for (const job of queue) cache.delete(job.key);
  queue = [];
  try {
    const sound = get(item, true);
    for (const upcoming of next) get(upcoming, false);
    const { samples, starts } = await sound;
    if (playing !== mine) return;

    audio ??= new AudioContext({ sampleRate: RATE });
    if (audio.state !== 'running') await audio.resume();
    if (playing !== mine) return;
    const buffer = audio.createBuffer(1, Math.max(1, samples.length), RATE);
    buffer.copyToChannel(samples, 0);
    const gain = audio.createGain();
    gain.gain.value = volume;
    const source = audio.createBufferSource();
    source.buffer = buffer;
    source.connect(gain).connect(audio.destination);
    mine.source = source;
    const begin = audio.currentTime + 0.02;
    source.start(begin);
    port.postMessage({ type: 'start', id });

    let word = -1;
    const delay = audio.outputLatency || 0;
    mine.timer = setInterval(() => {
      const now = audio.currentTime - begin - delay;
      let w = word;
      while (w + 1 < starts.length && starts[w + 1] <= now) w += 1;
      if (w !== word) {
        word = w;
        port.postMessage({ type: 'word', id, word });
      }
    }, 25);
    source.onended = () => {
      if (playing !== mine) return;
      clearInterval(mine.timer);
      playing = null;
      port.postMessage({ type: 'end', id });
      restLater();
    };
  } catch (error) {
    if (playing === mine) playing = null;
    port.postMessage({ type: 'fail', id, message: error.message });
  }
}

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'kokoro') return;
  restLater();
  port.onMessage.addListener((message) => {
    restLater();
    if (message.type === 'speak') speak(port, message);
    else if (message.type === 'stop' && playing?.port === port) stop(false);
    else if (message.type === 'prepare') for (const item of message.items) get(item, false);
  });
  port.onDisconnect.addListener(() => {
    if (playing?.port === port) stop(false);
  });
});
restLater();
