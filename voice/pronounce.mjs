// Turns written words into the sounds Kokoro understands.
// The dictionary and number rules come from HeadTTS (see english/LICENSE.headtts).
import { Language } from './english/language-en-us.mjs';

const LETTERS = {
  A: 'A', B: 'bi', C: 'si', D: 'di', E: 'i', F: 'ɛf', G: 'ʤi', H: 'Aʧ', I: 'I', J: 'ʤA', K: 'kA', L: 'ɛl', M: 'ɛm',
  N: 'ɛn', O: 'O', P: 'pi', Q: 'kju', R: 'ɑɹ', S: 'ɛs', T: 'ti', U: 'ju', V: 'vi', W: 'dʌbᵊlju', X: 'ɛks', Y: 'wI', Z: 'zi',
};

// Small words are said lightly in real speech. The dictionary stresses them, which sounds robotic.
const LIGHT = {
  THE: 'ðə', A: 'ə', AN: 'ən', TO: 'tə', OF: 'ʌv', AND: 'ænd', IN: 'ɪn', ON: 'ˌɔn', AT: 'æt', FOR: 'fɔɹ', FROM: 'fɹʌm',
  WITH: 'wɪð', IS: 'ɪz', ARE: 'ɑɹ', WAS: 'wʌz', WERE: 'wɜɹ', BE: 'bi', BEEN: 'bˌɪn', AS: 'æz', OR: 'ɔɹ', BY: 'bI', IT: 'ɪt',
  ITS: 'ɪts', "IT'S": 'ɪts', THAT: 'ðæt', THIS: 'ðɪs', THESE: 'ðˌiz', THOSE: 'ðˌOz', HAS: 'hæz', HAVE: 'hæv', HAD: 'hæd',
  CAN: 'kæn', WILL: 'wɪl', WOULD: 'wʊd', COULD: 'kʊd', SHOULD: 'ʃʊd', DO: 'dˌu', DOES: 'dˌʌz', DID: 'dˌɪd', I: 'I', YOU: 'ju',
  WE: 'wi', HE: 'hi', SHE: 'ʃi', THEY: 'ðA', THEM: 'ðɛm', THEIR: 'ðɛɹ', THERE: 'ðɛɹ', HIS: 'hɪz', HER: 'hɜɹ', OUR: 'ˌWɜɹ', MY: 'mI',
  YOUR: 'jʊɹ', BUT: 'bʌt', IF: 'ɪf', THAN: 'ðæn', INTO: 'ˈɪntu', WHICH: 'wˌɪʧ', SO: 'sˌO', NOT: 'nˌɑt',
};

// Words the dictionary gets wrong or does not have.
const SPECIAL = {
  ABLITERATE: 'æblˈɪtɜɹˌAt', ABLITERATED: 'æblˈɪtɜɹˌAtᵻd', ABLITERATION: 'æblˌɪtɜɹˈAʃən', VRAM: 'vˈiɹˌæm', LORA: 'lˈɔɹə',
  QLORA: 'kjˌulˈɔɹə', GITHUB: 'ɡˈɪthˌʌb', COLAB: 'kˈOlˌæb', ONLINE: 'ˈɔnlˌIn', EMAIL: 'ˈimˌAl', EMAILS: 'ˈimˌAlz', APP: 'ˈæp',
  APPS: 'ˈæps', MLABONNE: 'ˌɛm ləbˈɔn', BLOG: 'blˈɔɡ', BLOGS: 'blˈɔɡz', DYSLEXIA: 'dɪslˈɛksiə', DYSLEXIC: 'dɪslˈɛksɪk', OPENAI: 'ˌOpᵊnˌAˈI', CHATGPT: 'ʧˌætʤˌipˌitˈi',
};

const SPELL = new Set(['AI', 'ID', 'IDS', 'IT', 'US', 'UK', 'EU', 'UI', 'UX', 'PR', 'HR', 'TV', 'PC', 'OS', 'IP', 'VS', 'ADHD', 'SFT', 'DPO', 'MLP', 'LLM', 'GPU', 'CPU']);
const SAID_AS = [
  [/\be\.g\.,?/gi, 'for example,'], [/\bi\.e\.,?/gi, 'that is,'], [/\betc\./gi, 'et cetera.'], [/\bvs\.?(?=\s|$)/gi, 'versus'],
  [/\bDr\.(?=\s|$)/g, 'Doctor'], [/\bMr\.(?=\s|$)/g, 'Mister'], [/\bMrs\.(?=\s|$)/g, 'Missus'], [/\bMs\.(?=\s|$)/g, 'Miz'],
  [/\bFig\.(?=\s|$)/g, 'Figure'], [/\bal\.(?=\s|$)/g, 'al'],
];
const MONEY = { $: 'dollars', '€': 'euros', '£': 'pounds' };
const SCALE = { K: 'thousand', M: 'million', B: 'billion', T: 'trillion' };

const VOICELESS = /[ptkfθ]$/;
const HISSING = /[szʃʒʧʤ]$/;
const plural = (sounds) => sounds + (HISSING.test(sounds) ? 'ᵻz' : VOICELESS.test(sounds) ? 's' : 'z');
const past = (sounds) => sounds + (/[td]$/.test(sounds) ? 'ᵻd' : VOICELESS.test(sounds) || /[sʃʧ]$/.test(sounds) ? 't' : 'd');
const soften = (sounds) => sounds.replace(/ˈ/g, 'ˌ');

const SUFFIXES = [
  ['IZATIONS', (s) => `${soften(s)}əzˈAʃənz`], ['IZATION', (s) => `${soften(s)}əzˈAʃən`], ['IZING', (s) => `${s}ˌIzɪŋ`],
  ['IZED', (s) => `${s}ˌIzd`], ['IZES', (s) => `${s}ˌIzᵻz`], ['IZE', (s) => `${s}ˌIz`], ['NESS', (s) => `${s}nəs`],
  ['LESS', (s) => `${s}ləs`], ['ABLE', (s) => `${s}əbᵊl`], ['MENT', (s) => `${s}mənt`], ['ISM', (s) => `${s}ˌɪzəm`],
  ['ISTS', (s) => `${s}ɪsts`], ['IST', (s) => `${s}ɪst`], ['ING', (s) => `${s}ɪŋ`], ['ERS', (s) => `${s}ɜɹz`], ['ER', (s) => `${s}ɜɹ`],
  ['LY', (s) => `${s}li`], ['ED', past], ['ES', plural], ['S', plural],
];
const PREFIXES = {
  UN: 'ˌʌn', RE: 'ɹˌi', PRE: 'pɹˌi', NON: 'nˌɑn', DE: 'dˌi', OVER: 'ˌOvɜɹ', UNDER: 'ˌʌndɜɹ', MULTI: 'mˌʌlti', SUPER: 'sˌupɜɹ',
  HYPER: 'hˌIpɜɹ', INTER: 'ˌɪntɜɹ', ANTI: 'ˌænti', SUB: 'sˌʌb', MIS: 'mˌɪs', CO: 'kˌO', META: 'mˌɛTə', MICRO: 'mˌIkɹO', AUTO: 'ˌɔtO',
};

export class Pronouncer {
  async load(url) {
    this.language = new Language();
    await this.language.loadDictionary(url);
    this.known = new Map();
  }

  look(word) {
    if (SPECIAL[word]) return SPECIAL[word];
    const found = Object.hasOwn(this.language.dictionary, word) ? this.language.dictionary[word] : null;
    return found ? found.join('') : null;
  }

  // Works out a word that is not in the dictionary from parts that are.
  build(word, depth = 0) {
    const whole = this.look(word);
    if (whole || depth > 2 || word.length < 4) return whole;
    if (word.endsWith("'S")) {
      const stem = this.build(word.slice(0, -2), depth + 1);
      if (stem) return plural(stem);
    }
    for (const [ending, join] of SUFFIXES) {
      if (!word.endsWith(ending) || word.length - ending.length < 3) continue;
      const stem = word.slice(0, -ending.length);
      const options = [stem, `${stem}E`];
      if (stem.at(-1) === stem.at(-2)) options.push(stem.slice(0, -1));
      if (stem.endsWith('I')) options.push(`${stem.slice(0, -1)}Y`);
      for (const option of options) {
        const sounds = this.build(option, depth + 1);
        if (sounds) return join(sounds);
      }
    }
    return this.join(word, 4) || this.prefixed(word, depth) || this.join(word, 3);
  }

  // Two words pushed together, such as "codebase".
  join(word, shortest) {
    for (let cut = word.length - shortest; cut >= shortest; cut -= 1) {
      const left = this.look(word.slice(0, cut));
      const right = left && this.look(word.slice(cut));
      if (right) return left + soften(right);
    }
    return null;
  }

  prefixed(word, depth) {
    for (const [start, sounds] of Object.entries(PREFIXES)) {
      if (!word.startsWith(start) || word.length - start.length < 4) continue;
      const rest = this.build(word.slice(start.length), depth + 1);
      if (rest) return sounds + rest;
    }
    return null;
  }

  spell(letters) {
    const sounds = [...letters].map((c) => LETTERS[c]).filter(Boolean);
    return sounds.map((s, i) => (i === sounds.length - 1 ? 'ˈ' : 'ˌ') + s).join('');
  }

  // One plain word: letters and apostrophes only.
  sayPlain(word) {
    const upper = word.toUpperCase();
    const isCaps = word.length > 1 && /^[A-Z]+s?$/.test(word) && /[A-Z]{2}/.test(word);
    if (isCaps) {
      const core = word.replace(/s$/, '');
      const inDictionary = this.look(core);
      if (SPELL.has(core) || (!inDictionary && core.length <= 5)) {
        return word.endsWith('s') ? plural(this.spell(core)) : this.spell(core);
      }
    }
    if (LIGHT[upper] && !(word.length === 1 && word !== 'a' && word !== 'I' && word !== 'A')) return LIGHT[upper];
    if (word.length === 1) return this.spell(upper);
    if (!this.known.has(upper)) {
      let sounds = this.build(upper);
      if (!sounds) {
        sounds = this.language.phonemizeWord(upper).join('');
        if (!/ˈ/.test(sounds)) sounds = sounds.replace(/[AIOQWYaeiouæɑɐɒɔəɛɜɪʊʌ]/, 'ˈ$&');
      }
      this.known.set(upper, sounds);
    }
    return this.known.get(upper);
  }

  // One word as it appears on the page, with any punctuation around it.
  say(raw) {
    let text = raw.replace(/[‘’]/g, "'").replace(/[“”«»]/g, '"').replace(/\u00AD/g, '');
    for (const [from, to] of SAID_AS) text = text.replace(from, to);
    text = text
      .replace(/([$€£])\s?([\d,.]*\d)([KMBT])?(?![A-Za-z])/g, (_, sign, n, scale) => `${n} ${scale ? `${SCALE[scale]} ` : ''}${MONEY[sign]}`)
      .replace(/(\d)\s?%/g, '$1 percent')
      .replace(/^([^\p{L}\d]*\d+)[-–](?=\d+[^\p{L}\d]*$)/u, '$1 to ') // 10-20, but not Llama-3-8B
      .replace(/(\d)x(?=[A-Z\d])/g, '$1 times ')
      .replace(/&/g, ' and ').replace(/\+/g, ' plus ').replace(/=/g, ' equals ').replace(/~(?=\d)/g, 'about ').replace(/×/g, ' times ')
      .replace(/@/g, ' at ').replace(/[/_\\|#*<>~^`]/g, ' ')
      .replace(/([\p{L}\d])-(?=[\p{L}\d])/gu, '$1 ')
      .replace(/([A-Za-z])(?=\d)/g, '$1 ')
      .replace(/(\d)(?!(?:st|nd|rd|th|s)\b)(?=[A-Za-z])/gi, '$1 ')
      .replace(/[–—]+/g, '—');

    const isArticle = /^[^\p{L}\d]*A[^\p{L}\d]*$/u.test(raw); // "A dog", not the A in A6000
    const out = [];
    for (let bit of text.split(/\s+/).filter(Boolean)) {
      if (/\d/.test(bit)) {
        const part = { type: 'text', value: bit };
        this.language.partSetText(part, 0, [part]);
        // Number words come back in capitals. Make them ordinary words so they are not spelled out.
        bit = part.text.replace(/\b[A-Z]{3,}\b/g, (w) => (bit.includes(w) ? w : w.toLowerCase())).replace(/([a-z])-([a-z])/g, '$1 $2').trim();
      }
      let sounds = '';
      for (const token of bit.match(/[\p{L}']+|\s+|[^\p{L}\s']+/gu) || []) {
        if (/\s/.test(token)) sounds += ' ';
        else if (/\p{L}/u.test(token)) {
          const plain = token.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/^'+|'+$/g, '');
          // FailSpy, LazyAxolotl: say each half, unless the whole word is known.
          const halves = this.look(plain.toUpperCase()) ? [plain] : plain.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z]{2,})([A-Z][a-z]{2,})/g, '$1 $2').split(' ');
          sounds += halves.map((half) => (half === 'A' && !isArticle ? this.spell('A') : /[A-Za-z]/.test(half) ? this.sayPlain(half) : '')).join(' ');
        } else sounds += token.replace(/[[{]/g, '(').replace(/[\]}]/g, ')').replace(/[^;:,.!?—…"()]/g, '').replace(/\.{2,}/g, '…');
      }
      if (sounds) out.push(sounds);
    }
    return out.join(' ');
  }
}
