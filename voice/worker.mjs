// Makes the speech. Runs on this computer, away from the page, so nothing freezes.
import * as ort from './engine/ort.jspi.min.mjs';
import { Pronouncer } from './pronounce.mjs';

const RATE = 24000; // sound samples per second
const FRAMES = 40; // Kokoro measures word lengths in 1/40ths of a second
const LIMIT = 400; // the most sounds Kokoro can take at once is 510

// These steps run faster on the main processor than on the graphics chip.
const ON_CPU = [
  '/encoder/text_encoder/lstm/LSTM', '/encoder/predictor/text_encoder/lstms.0/LSTM', '/encoder/predictor/text_encoder/lstms.2/LSTM',
  '/encoder/predictor/text_encoder/lstms.4/LSTM', '/encoder/predictor/lstm/LSTM', '/encoder/shared/LSTM',
];

ort.env.wasm.wasmPaths = new URL('./engine/', import.meta.url).href;
ort.env.logLevel = 'error';

const pronouncer = new Pronouncer();
const styles = new Map();
let session;
let tokens;

async function load({ device = 'webgpu' } = {}) {
  if (device === 'webgpu' && !(await navigator.gpu?.requestAdapter())) throw new Error('This browser has no WebGPU.');
  const started = performance.now();
  [tokens] = await Promise.all([
    fetch(new URL('./tokens.json', import.meta.url)).then((r) => r.json()),
    pronouncer.load(new URL('./english/en-us.txt', import.meta.url).href),
    ort.InferenceSession.create(new URL('./model.onnx', import.meta.url).href, {
      executionProviders: [device === 'webgpu' ? { name: 'webgpu', forceCpuNodeNames: ON_CPU, storageBufferCacheMode: 'lazyRelease' } : 'wasm'],
      // The weights sit in their own files and go straight to the graphics chip.
      // There are 8 files because GitHub doesn't take files over 100 MB.
      // With the setting above, this keeps memory near 0.7 GB instead of over 2 GB.
      externalData: Array.from({ length: 8 }, (_, i) => ({
        path: `model.weights.${i}`,
        data: new URL(`./model.weights.${i}`, import.meta.url).href,
      })),
      enableCpuMemArena: false,
      extra: { session: { use_device_allocator_for_initializers: '1' } },
    }).then((s) => { session = s; }),
  ]);
  return Math.round(performance.now() - started);
}

async function styleOf(voice) {
  if (!styles.has(voice)) {
    const response = await fetch(new URL(`./voices/${voice}.bin`, import.meta.url));
    styles.set(voice, new Float32Array(await response.arrayBuffer()));
  }
  return styles.get(voice);
}

// Each word becomes a list of token numbers, so we know exactly which sound belongs to which word.
function tokensFor(words) {
  return words.map((word) => [...`${pronouncer.say(word)} `].map((c) => tokens[c]).filter((n) => n !== undefined));
}

// Long sentences are cut into groups that fit, at a comma when there is one nearby.
function groupsOf(words, lists) {
  const groups = [];
  let from = 0;
  let size = 0;
  let comma = -1;
  for (let i = 0; i < lists.length; i += 1) {
    if (size + lists[i].length > LIMIT && i > from) {
      const cut = comma > from ? comma + 1 : i;
      groups.push([from, cut]);
      from = cut;
      size = lists.slice(from, i).reduce((n, l) => n + l.length, 0);
      comma = -1;
    }
    size += lists[i].length;
    if (/[,;:]["”')]*$/.test(words[i])) comma = i;
  }
  groups.push([from, lists.length]);
  return groups;
}

function trimEnd(samples, keep) {
  let end = samples.length;
  while (end > 0 && Math.abs(samples[end - 1]) < 0.004) end -= 1;
  return samples.subarray(0, Math.min(samples.length, end + keep));
}

async function make({ words, voice, speed }) {
  const lists = tokensFor(words);
  const style = await styleOf(voice);
  const starts = [];
  const parts = [];
  let offset = 0;
  for (const [from, to] of groupsOf(words, lists)) {
    const ids = lists.slice(from, to).flat();
    if (!ids.length) {
      for (let i = from; i < to; i += 1) starts.push(offset / RATE);
      continue;
    }
    const at = Math.min(ids.length, 509) * 256;
    const result = await session.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from([0, ...ids, 0].map(BigInt)), [1, ids.length + 2]),
      style: new ort.Tensor('float32', style.slice(at, at + 256), [1, 256]),
      speed: new ort.Tensor('float32', new Float32Array([speed]), [1]),
    });
    const lengths = Array.from(result.durations.data, Number);
    let frame = lengths[0];
    let token = 1;
    for (let i = from; i < to; i += 1) {
      starts.push(offset / RATE + frame / FRAMES);
      for (let n = 0; n < lists[i].length; n += 1) frame += lengths[token + n];
      token += lists[i].length;
    }
    const sound = trimEnd(result.waveform.data, RATE * 0.22);
    parts.push(sound.slice());
    offset += sound.length;
    for (const tensor of Object.values(result)) tensor.dispose?.();
  }
  const samples = new Float32Array(offset);
  let at = 0;
  for (const part of parts) {
    samples.set(part, at);
    at += part.length;
  }
  return { samples, starts };
}

let line = Promise.resolve();
self.onmessage = ({ data }) => {
  line = line.then(async () => {
    try {
      if (data.type === 'load') self.postMessage({ type: 'loaded', took: await load(data) });
      else if (data.type === 'sounds') self.postMessage({ type: 'made', id: data.id, sounds: data.words.map((w) => pronouncer.say(w)) });
      else if (data.type === 'make') {
        const started = performance.now();
        const { samples, starts } = await make(data);
        self.postMessage({ type: 'made', id: data.id, samples, starts, took: performance.now() - started }, [samples.buffer]);
      }
    } catch (error) {
      self.postMessage({ type: 'failed', id: data.id, message: String(error?.message || error) });
    }
  });
};
