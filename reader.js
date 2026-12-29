// Focus Reader: turns the article on this page into short pieces you can read or hear.
// Everything stays on this computer, including the Kokoro voice. Nothing is sent anywhere.
(() => {
  if (globalThis.__focusReader) {
    globalThis.__focusReader.toggle();
    return;
  }

  // ---------- Saved settings and place ----------

  const DEFAULTS = {
    size: 28,
    spacing: 'wide',
    font: 'verdana',
    theme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'cream',
    amount: 'medium',
    rate: 1,
    voice: '',
    autoNext: true,
    checkIn: true,
    volume: 1,
    mode: 'focus', // 'focus' = one piece at a time, 'page' = highlight on the page itself, 'speed' = one word at a time
    sound: true,
    wpm: 300, // words a minute when speed reading
    climb: false, // speed reading gets faster as it goes
  };
  const AMOUNT = { little: 25, medium: 45, more: 90 };

  const memory = {};
  const store = {
    async get(key) {
      try {
        return (await chrome.storage.local.get(key))[key];
      } catch {
        return memory[key];
      }
    },
    set(key, value) {
      memory[key] = value;
      try {
        chrome.storage.local.set({ [key]: value });
      } catch {
        /* running outside the extension: keep it in memory */
      }
    },
  };

  // ---------- Finding the article ----------

  const SKIP_TAGS =
    'nav,aside,footer,form,button,input,select,textarea,script,style,noscript,template,svg,dialog,iframe,video,audio,canvas,' +
    '[role=navigation],[role=complementary],[role=dialog],[role=button],[aria-hidden=true],[hidden],' +
    '.mw-editsection,.navbox,.infobox,.hatnote,.reflist,.metadata,annotation';
  const SKIP_NAMES =
    /(^|[\s_-])(comments?|share|sharing|social|related|recommended|recommendations|newsletter|subscribe|promo|advert|advertisement|ads?|cookie|breadcrumbs?|toc|sidebar|disqus)($|[\s_-])/i;
  const BLOCK_TAGS =
    /^(ADDRESS|ARTICLE|BLOCKQUOTE|DD|DIV|DL|DT|FIGURE|FIGCAPTION|H[1-6]|HEADER|HR|LI|MAIN|OL|P|PRE|SECTION|TABLE|UL|DETAILS|SUMMARY|CENTER)$/;
  const BACK_MATTER =
    /^(references|further reading|external links|see also|notes|footnotes|citations|bibliography|sources|works cited)$/i;
  const BYLINE = /^(by |written by|updated|published|posted|reviewed|medically reviewed|expert review|author|\d+ min)/i;
  const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}\u{1F3FB}-\u{1F3FF}]/gu;

  const lengthOf = (el) => el.textContent.trim().length;

  function isSkipped(el, rootLength) {
    if (el.matches(SKIP_TAGS)) return true;
    const names = `${typeof el.className === 'string' ? el.className : ''} ${el.id || ''}`;
    if (SKIP_NAMES.test(names) && lengthOf(el) < rootLength * 0.4) return true;
    if (el.isConnected) {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return true;
    }
    return false;
  }

  function paragraphText(el) {
    let total = 0;
    for (const p of el.querySelectorAll('p')) total += lengthOf(p);
    return total;
  }

  function findRoot() {
    const scores = new Map();
    const add = (el, n) => {
      if (el && el !== document.documentElement) scores.set(el, (scores.get(el) || 0) + n);
    };
    for (const p of document.querySelectorAll('p')) {
      const n = lengthOf(p);
      if (n < 40 || p.closest('nav,aside,footer,form,[role=dialog]')) continue;
      let linked = 0;
      for (const a of p.querySelectorAll('a')) linked += lengthOf(a);
      const worth = n * (1 - Math.min(1, linked / n));
      add(p.parentElement, worth);
      add(p.parentElement?.parentElement, worth * 0.5);
      add(p.parentElement?.parentElement?.parentElement, worth * 0.25);
    }
    let best = null;
    let top = 0;
    for (const [el, score] of scores) {
      if (score > top) {
        best = el;
        top = score;
      }
    }
    if (!best || top < 200) {
      // Some pages do not use paragraph tags at all.
      const fallback = [...document.querySelectorAll('article,main,[role=main]')].sort(
        (a, b) => lengthOf(b) - lengthOf(a)
      )[0];
      if (fallback && lengthOf(fallback) > 300) return fallback;
      // Older sites put plain text and line breaks straight into one element.
      let plain = null;
      let most = 600;
      for (const el of document.querySelectorAll('td,div,font,span,section,center,body')) {
        let own = 0;
        for (const node of el.childNodes) if (node.nodeType === Node.TEXT_NODE) own += node.data.trim().length;
        if (own > most) {
          plain = el;
          most = own;
        }
      }
      return plain;
    }
    const article = best.closest('article,[itemprop=articleBody]');
    if (article) return article;
    while (
      best.parentElement &&
      best.parentElement !== document.body &&
      paragraphText(best.parentElement) > paragraphText(best) * 1.5
    ) {
      best = best.parentElement;
    }
    return best;
  }

  // ---------- Turning the article into blocks ----------

  // A word keeps its styling: { text, runs: [{ s, b, c }] }  (b = bold, c = code)
  // It also keeps where it starts and ends on the page: from and to are [text node, position].
  function wordsFromNodes(nodes, rootLength) {
    const words = [];
    let open = null;
    const push = (s, b, c, node, at) => {
      if (!open) {
        open = { text: '', runs: [], from: [node, at] };
        words.push(open);
      }
      open.text += s;
      open.runs.push({ s, b, c });
      open.to = [node, at + s.length];
    };
    const walk = (node, b, c) => {
      if (node.nodeType === Node.TEXT_NODE) {
        let at = 0;
        for (const bit of node.data.split(/(\s+)/)) {
          if (/^\s+$/.test(bit)) open = null;
          else if (bit) push(bit, b, c, node, at);
          at += bit.length;
        }
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const tag = node.tagName;
      if (tag === 'BR') {
        open = null;
        return;
      }
      if (tag === 'IMG' || tag === 'UL' || tag === 'OL' || tag === 'PRE') return;
      if (tag === 'SUP' && /^[\s[\]\d,a-z]{1,6}$/i.test(node.textContent) && node.querySelector('a')) return;
      // Some sites make a word in a sentence a button (to show its meaning). Keep those words.
      const wordButton = tag === 'BUTTON' && node.closest('p,li') && lengthOf(node) < 60;
      if (!wordButton && isSkipped(node, rootLength)) return;
      const bold = b || /^(B|STRONG)$/.test(tag);
      const code = c || /^(CODE|KBD|SAMP)$/.test(tag);
      if (BLOCK_TAGS.test(tag)) open = null;
      for (const child of node.childNodes) walk(child, bold, code);
      if (BLOCK_TAGS.test(tag)) open = null;
    };
    for (const node of nodes) walk(node, false, false);
    return words;
  }

  const wordsFromText = (text) =>
    text
      .split(/\s+/)
      .filter(Boolean)
      .map((s) => ({ text: s, runs: [{ s }] }));

  function imageFrom(img) {
    let src = img.currentSrc || img.src || '';
    if ((!src || src.startsWith('data:')) && img.dataset.src) src = img.dataset.src;
    if (!src) return null;
    const width = img.naturalWidth || Number(img.getAttribute('width')) || 0;
    if (width && width < 120) return null;
    return { kind: 'image', src, alt: img.alt || '', caption: '' };
  }

  function blocksFrom(root) {
    const blocks = [];
    const rootLength = lengthOf(root);

    const addImages = (el) => {
      const images = el.tagName === 'IMG' ? [el] : [...el.querySelectorAll('img')];
      for (const img of images) {
        if (img.closest('button,nav,aside')) continue;
        const image = imageFrom(img);
        if (image) blocks.push(image);
      }
    };

    const visit = (nodes, quote) => {
      let inline = [];
      const flush = () => {
        const words = wordsFromNodes(inline, rootLength);
        if (words.length) blocks.push({ kind: quote ? 'quote' : 'p', words });
        for (const node of inline) if (node.nodeType === Node.ELEMENT_NODE) addImages(node);
        inline = [];
      };

      for (const node of nodes) {
        if (node.nodeType === Node.TEXT_NODE) {
          inline.push(node);
          continue;
        }
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const tag = node.tagName;
        if (tag === 'BR') {
          // Two line breaks in a row mean a new paragraph.
          const previous = inline.findLast((n) => n.nodeType === Node.ELEMENT_NODE || n.data.trim());
          if (previous?.tagName === 'BR') flush();
          else inline.push(node);
          continue;
        }
        const holdsBlocks = node.querySelector?.('p,div,ul,ol,pre,table,h1,h2,h3,h4,h5,h6,blockquote,figure');
        if (!BLOCK_TAGS.test(tag) && !holdsBlocks) {
          inline.push(node);
          continue;
        }
        flush();
        if (isSkipped(node, rootLength)) continue;

        if (/^H[1-6]$/.test(tag)) {
          const words = wordsFromNodes([node], rootLength);
          const text = words
            .map((w) => w.text)
            .join(' ')
            .replace(EMOJI, '')
            .replace(/\s*[#¶§]\s*$/, '')
            .trim();
          if (text) blocks.push({ kind: 'heading', level: Number(tag[1]), text, words });
        } else if (tag === 'PRE') {
          const code = node.textContent.trim();
          if (code) blocks.push({ kind: 'code', code });
        } else if (tag === 'UL' || tag === 'OL') {
          let n = Number(node.getAttribute('start')) || 1;
          for (const li of node.children) {
            if (li.tagName !== 'LI' || isSkipped(li, rootLength)) continue;
            const words = wordsFromNodes([li], rootLength);
            if (words.length) blocks.push({ kind: 'li', marker: tag === 'OL' ? `${n}.` : '•', words });
            n += 1;
            addImages(li);
            for (const inner of li.querySelectorAll(':scope > ul, :scope > ol, :scope > pre')) {
              visit([inner], quote);
            }
          }
        } else if (tag === 'TABLE') {
          if (node.querySelector('p') && node.rows.length < 3) {
            visit(node.childNodes, quote);
            continue;
          }
          const rows = [...node.rows]
            .slice(0, 60)
            .map((row) => [...row.cells].map((cell) => cell.textContent.replace(/\s+/g, ' ').trim()));
          if (rows.length) blocks.push({ kind: 'table', rows });
        } else if (tag === 'FIGURE' && !node.querySelector('pre,table,blockquote')) {
          const before = blocks.length;
          addImages(node);
          const caption = node.querySelector('figcaption')?.textContent.replace(/\s+/g, ' ').trim();
          if (caption && blocks.length > before) blocks[blocks.length - 1].caption = caption;
        } else {
          visit(node.childNodes, quote || tag === 'BLOCKQUOTE');
        }
      }
      flush();
    };

    // Table bodies and rows are not in BLOCK_TAGS, so the generic walk above still reaches their cells.
    visit(root.childNodes, false);

    // Drop "Written by", "Updated" and similar lines that sit above the first real paragraph.
    const firstReal = blocks.findIndex((b) => b.kind === 'p' && b.words.length >= 15);
    return blocks.filter(
      (b, i) => !(i < firstReal && b.kind === 'p' && b.words.length < 15 && BYLINE.test(b.words.map((w) => w.text).join(' ')))
    );
  }

  function readPage({ useSelection = true } = {}) {
    const h1s = [...document.querySelectorAll('h1')].filter((h) => h.textContent.trim());
    const heading = h1s[0]?.textContent.replace(/\s+/g, ' ').trim();
    const title = (
      heading ||
      document.querySelector('meta[property="og:title"]')?.content ||
      document.title ||
      'This page'
    )
      .replace(EMOJI, '')
      .trim();

    const selection = getSelection();
    if (useSelection && selection && !selection.isCollapsed && selection.toString().trim().length > 200) {
      const holder = document.createElement('div');
      holder.append(selection.getRangeAt(0).cloneContents());
      return { title: 'The text you picked', blocks: blocksFrom(holder), place: null };
    }

    const root = findRoot();
    const blocks = root ? blocksFrom(root) : [];
    const same = (a, b) => a.toLowerCase().replace(/\W/g, '') === b.toLowerCase().replace(/\W/g, '');
    return {
      title,
      titleWords: heading && h1s[0].getClientRects().length ? wordsFromNodes([h1s[0]], Infinity) : [],
      blocks: blocks.filter((b) => !(b.kind === 'heading' && same(b.text, title))),
      place: location.origin + location.pathname + location.search,
    };
  }

  function readText(text) {
    const clean = text.replace(/\r/g, '').trim();
    let chunks = clean.split(/\n\s*\n/);
    if (chunks.length === 1) {
      const lines = clean.split('\n');
      if (Math.max(...lines.map((l) => l.length)) > 110) chunks = lines;
    }
    const blocks = [];
    for (const chunk of chunks) {
      const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean);
      if (!lines.length) continue;
      let loose = [];
      const flush = () => {
        // Text copied from a PDF breaks words across lines with a hyphen.
        const joined = loose.join('\n').replace(/([a-z])-\n([a-z])/g, '$1$2').replace(/\n/g, ' ');
        loose = [];
        if (!joined) return;
        const words = wordsFromText(joined);
        const headingLike = words.length <= 10 && !/[.!?:;,]$/.test(joined) && chunks.length > 1;
        blocks.push(headingLike ? { kind: 'heading', level: 2, text: joined, words } : { kind: 'p', words });
      };
      for (const line of lines) {
        const item = line.match(/^([-•*–]|\d{1,2}[.)])\s+(.*)/);
        if (item) {
          flush();
          blocks.push({ kind: 'li', marker: /\d/.test(item[1]) ? item[1] : '•', words: wordsFromText(item[2]) });
        } else {
          loose.push(line);
        }
      }
      flush();
    }
    return { title: 'Your text', blocks, place: null };
  }

  // ---------- Cutting blocks into short pieces ----------

  const language = (document.documentElement.lang || navigator.language || 'en').replace('_', '-');
  let segmenter;
  try {
    segmenter = new Intl.Segmenter(language, { granularity: 'sentence' });
  } catch {
    segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
  }
  const ABBREVIATION = /(^|[\s(])(e\.g|i\.e|et al|etc|dr|mr|mrs|ms|vs|fig|no|st|prof|inc|u\.s)\.$/i;

  function sentencesFrom(words) {
    const starts = [];
    let text = '';
    for (const word of words) {
      starts.push(text.length);
      text += `${word.text} `;
    }
    const breaks = [...segmenter.segment(text)].map((s) => s.index);
    const sentences = [];
    let b = 0;
    words.forEach((word, i) => {
      let fresh = i === 0;
      while (b < breaks.length && breaks[b] <= starts[i]) {
        if (breaks[b] > 0) fresh = true;
        b += 1;
      }
      const last = sentences[sentences.length - 1];
      if (fresh && last) {
        const said = last.map((w) => w.text).join(' ');
        if (ABBREVIATION.test(said)) fresh = false;
      }
      if (fresh) sentences.push([word]);
      else last.push(word);
    });
    return sentences;
  }

  // Which heading size splits this article into parts.
  function partLevelOf(blocks) {
    const levels = {};
    for (const b of blocks) if (b.kind === 'heading') levels[b.level] = (levels[b.level] || 0) + 1;
    const used = Object.keys(levels).map(Number).sort((a, b) => a - b);
    return used.find((l) => levels[l] >= 2) ?? used[0] ?? 2;
  }

  function buildDocument(source, amount) {
    const max = AMOUNT[amount] || AMOUNT.medium;
    const partLevel = partLevelOf(source.blocks);

    const pieces = [];
    const parts = [{ name: 'Intro', first: 0, count: 0 }];
    const leftOut = [];
    let words = 0;
    let piece = null;
    let heading = null;
    let skipping = false;

    const newPiece = () => {
      piece = { part: parts.length - 1, heading, paras: [], extras: [], n: 0, start: words };
      heading = null;
      pieces.push(piece);
      parts[piece.part].count += 1;
      return piece;
    };

    newPiece().title = source.title;
    piece = null;

    for (const block of source.blocks) {
      if (block.kind === 'heading') {
        const isPart = block.level <= partLevel;
        if (isPart) skipping = BACK_MATTER.test(block.text);
        if (skipping) {
          if (isPart) leftOut.push(block.text);
          continue;
        }
        if (isPart) {
          // A heading with nothing under it should not leave an empty part behind.
          if (parts[parts.length - 1].count === 0) parts.pop();
          parts.push({ name: block.text, first: pieces.length, count: 0 });
        }
        heading = { text: block.text, big: isPart };
        piece = null;
        continue;
      }
      if (skipping) continue;

      if (block.kind === 'code' || block.kind === 'image' || block.kind === 'table') {
        if (!piece) newPiece();
        piece.extras.push(block);
        continue;
      }

      const sentences = sentencesFrom(block.words);
      const total = block.words.length;
      if (!piece || piece.extras.length || piece.n + total > max) newPiece();
      let para = null;
      sentences.forEach((sentence, i) => {
        const isShortTail = i === sentences.length - 1 && sentence.length < 9 && piece.n + sentence.length <= max * 1.25;
        if (piece.n > 0 && piece.n + sentence.length > max && !isShortTail) {
          newPiece();
          para = null;
        }
        if (!para) {
          para = { kind: block.kind, marker: i === 0 ? block.marker : '', sentences: [] };
          piece.paras.push(para);
        }
        para.sentences.push(sentence);
        piece.n += sentence.length;
        words += sentence.length;
      });
    }
    if (parts[parts.length - 1].count === 0) parts.pop();

    // A long article with no headings would be one huge part. Split it so the end always feels close.
    if (parts.length === 1 && pieces.length > 24) {
      const total = Math.round(pieces.length / 12);
      parts.length = 0;
      for (let i = 0; i < total; i += 1) {
        const first = i * 12;
        const end = i === total - 1 ? pieces.length : first + 12;
        parts.push({ name: `Part ${i + 1}`, first, count: end - first });
        for (let k = first; k < end; k += 1) pieces[k].part = i;
      }
    }
    return { title: source.title, pieces, parts, words, leftOut };
  }

  // The same article as one long list of sentences, for reading on the page itself.
  // `start` counts words the same way buildDocument does, so both modes share one saved place.
  function pageSentences(source) {
    const partLevel = partLevelOf(source.blocks);
    const list = [];
    let start = 0;
    let skipping = false;
    const add = (words) => list.push({ words, start, ...spokenLine(words) });
    if (source.titleWords?.length) add(source.titleWords);
    for (const block of source.blocks) {
      if (block.kind === 'heading') {
        if (block.level <= partLevel) skipping = BACK_MATTER.test(block.text);
        if (!skipping && block.words?.length) add(block.words);
      } else if (!skipping && block.words) {
        for (const sentence of sentencesFrom(block.words)) {
          add(sentence);
          start += sentence.length;
        }
      }
    }
    return list.filter((line) => /[\p{L}\p{N}]/u.test(line.text));
  }

  // ---------- The voice ----------

  const synth = globalThis.speechSynthesis;
  const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|wobble|good news|jester|organ|superstar|trinoids|whisper|zarvox|fred|junior|kathy|ralph|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;

  function listVoices() {
    const base = language.slice(0, 2).toLowerCase();
    const all = (synth?.getVoices() || []).filter((v) => v.lang.toLowerCase().startsWith(base));
    const onDevice = all.filter((v) => v.localService);
    const pool = onDevice.length ? onDevice : all;
    const natural = pool.filter((v) => !NOVELTY.test(v.name));
    const rank = (v) =>
      (/premium/i.test(v.name) ? 0 : /enhanced/i.test(v.name) ? 1 : /samantha/i.test(v.name) ? 2 : 3) +
      (v.lang.replace('_', '-') === navigator.language ? 0 : 0.5);
    return (natural.length ? natural : pool).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  }

  // What to say for these words, and where each word starts inside it.
  function spokenLine(words) {
    let text = '';
    const said = words.map((word) => (/^\(?https?:\/\//.test(word.text) ? 'link' : word.text.replace(EMOJI, '')));
    const offsets = said.map((word) => {
      const start = text.length;
      text += `${word} `;
      return start;
    });
    return { text, offsets, said };
  }

  // Kokoro: a natural voice that runs on this computer, in a hidden page of the add-on.
  const KOKORO = [
    ['af_heart', 'Heart'],
    ['af_bella', 'Bella'],
    ['bf_emma', 'Emma'],
    ['am_michael', 'Michael'],
    ['am_fenrir', 'Fenrir'],
    ['bm_george', 'George'],
  ];
  const kokoro = {
    broken: false,
    line: null, // the connection to the hidden page
    current: null, // { id, on, timers } for the sentence being said
    count: 0,

    available() {
      return !this.broken && Boolean(globalThis.chrome?.runtime?.id) && /^en/i.test(language);
    },
    // Which Kokoro voice these settings mean, or null for a Mac voice. Kokoro is the default.
    voice(settings) {
      if (!this.available()) return null;
      const voice = settings.voice || 'kokoro:af_heart';
      return voice.startsWith('kokoro:') ? voice.slice(7) : null;
    },
    connect() {
      this.line ??= (async () => {
        if (!(await chrome.runtime.sendMessage('kokoro'))) throw new Error('The voice page did not open.');
        const port = chrome.runtime.connect({ name: 'kokoro' });
        port.onMessage.addListener((message) => this.hear(message));
        port.onDisconnect.addListener(() => {
          this.line = null;
          if (this.current) this.finish('fail');
        });
        return port;
      })().catch((error) => {
        this.line = null;
        throw error;
      });
      return this.line;
    },
    finish(how) {
      const { on, timers } = this.current;
      timers.forEach(clearTimeout);
      this.current = null;
      on[how]();
    },
    hear({ type, id, word }) {
      if (!this.current || id !== this.current.id) return;
      if (type === 'start') {
        this.current.timers.forEach(clearTimeout);
        this.current.on.start();
      } else if (type === 'word') this.current.on.word(word);
      else this.finish(type === 'end' ? 'end' : type === 'stopped' ? 'taken' : 'fail');
    },
    speak(line, settings, on, next) {
      const voice = this.voice(settings);
      const item = ({ said }) => ({ words: said, voice, speed: settings.rate });
      this.count += 1;
      const id = this.count;
      this.current = {
        id,
        on,
        timers: [setTimeout(() => on.wait(), 400), setTimeout(() => this.current?.id === id && this.finish('fail'), 45000)],
      };
      this.connect().then(
        (port) => {
          if (this.current?.id !== id) return;
          port.postMessage({ type: 'speak', id, item: item(line), next: next.map(item), volume: settings.volume });
        },
        () => this.current?.id === id && this.finish('fail')
      );
    },
    // Gets sentences ready ahead of time, so Listen starts right away.
    prepare(lines, settings) {
      clearTimeout(this.soon);
      const voice = this.voice(settings);
      if (!voice) return;
      this.soon = setTimeout(() => {
        const items = lines.filter((line) => /[\p{L}\p{N}]/u.test(line.text)).map(({ said }) => ({ words: said, voice, speed: settings.rate }));
        this.connect().then((port) => port.postMessage({ type: 'prepare', items }), () => {});
      }, 350);
    },
    cancel() {
      clearTimeout(this.soon);
      if (!this.current) return;
      this.current.timers.forEach(clearTimeout);
      this.current = null;
      this.line?.then((port) => port.postMessage({ type: 'stop' }), () => {});
    },
  };

  function hush() {
    synth?.cancel();
    kokoro.cancel();
  }

  let currentUtterance = null; // held so the browser does not throw it away mid-sentence

  // Says one line. Calls on.word(index) for each word, then on.end() or on.fail(message).
  // Also: on.wait() while a voice is getting ready, on.start() when sound begins, on.note(text) for news,
  // and on.taken() when another tab starts reading. `next` is what comes after, so it can be made early.
  function utter(line, settings, on, next = []) {
    if (kokoro.voice(settings)) {
      const fail = () => {
        kokoro.broken = true;
        on.start();
        on.note('Kokoro didn’t start, so this is a Mac voice.');
        utter(line, settings, on);
      };
      kokoro.speak(line, settings, { ...on, fail }, next);
      return;
    }
    const voices = listVoices();
    const voice = voices.find((v) => v.voiceURI === settings.voice) || voices[0];
    const u = new SpeechSynthesisUtterance(line.text);
    if (voice) u.voice = voice;
    u.lang = voice?.lang || language;
    u.rate = settings.rate;
    u.volume = settings.volume;
    const stuck = setTimeout(() => on.fail('The voice didn’t start. Try another voice in Settings.'), 6000);
    u.onstart = () => clearTimeout(stuck);
    u.onboundary = (e) => {
      if (e.name && e.name !== 'word') return;
      let w = 0;
      while (w + 1 < line.offsets.length && line.offsets[w + 1] <= e.charIndex) w += 1;
      on.word(w);
    };
    u.onend = () => {
      clearTimeout(stuck);
      on.end();
    };
    u.onerror = (e) => {
      clearTimeout(stuck);
      if (e.error !== 'canceled' && e.error !== 'interrupted') on.fail('The voice stopped. Try another voice in Settings.');
    };
    currentUtterance = u;
    synth.speak(u);
  }

  // The same walk through a line, at the same pace, with no sound.
  function walkQuietly(line, settings, on, isCurrent) {
    const step = (w) => {
      if (!isCurrent()) return;
      if (w >= line.words.length) {
        on.end();
        return;
      }
      on.word(w);
      const text = line.words[w].text;
      const pause = /[.!?]["”’)]*$/.test(text) ? 260 : /[,;:]$/.test(text) ? 120 : 0;
      setTimeout(() => step(w + 1), (130 + Math.min(text.length, 14) * 42 + pause) / settings.rate);
    };
    step(0);
  }

  // Keeps your place in the last 200 articles.
  function savePlaces(places) {
    const keep = Object.entries(places).sort((a, b) => b[1].when - a[1].when).slice(0, 200);
    store.set('places', Object.fromEntries(keep));
  }

  // ---------- Small helpers for building the screen ----------

  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value == null || value === false) continue;
      if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else if (key === 'class') el.className = value;
      else el.setAttribute(key, value === true ? '' : value);
    }
    el.append(...children.flat().filter((c) => c != null && c !== false));
    return el;
  }

  const ICONS = {
    back: 'M15 5l-7 7 7 7',
    next: 'M9 5l7 7-7 7',
    close: 'M6 6l12 12M18 6L6 18',
    down: 'M6 9l6 6 6-6',
    sliders: 'M4 8h9M19 8h1M4 16h1M11 16h9M16 5v6M8 13v6',
    play: 'M8 5.5v13l11-6.5z',
    page: 'M5 6h14M5 11h14M5 16h9',
    card: 'M4 6h16v12H4zM8 12h8',
    bolt: 'M13 3L5 14h6l-1 7 8-11h-6z',
    sound: 'M4 10v4h3l5 4V6l-5 4zM16 9.5a4 4 0 010 5M18.5 7a8 8 0 010 10',
    quiet: 'M4 10v4h3l5 4V6l-5 4zM16 10l4 4M20 10l-4 4',
    pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  };
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', name === 'play' || name === 'pause' ? 'icon solid' : 'icon');
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return svg;
  }

  const CSS_TEXT = `
    :host { all: initial; }
    *, *::before, *::after { box-sizing: border-box; }
    .look {
      --bg: #fbf4e4; --ink: #26323a; --soft: #59666d; --line: #dfd3b8; --panel: #fffaf0;
      --sentence: #f8e2ab; --word: #ffc233; --word-ink: #26323a; --hit: #c22d1a; --go: #1d5a55; --go-ink: #ffffff;
      --font: Verdana, sans-serif; --size: 28px; --letter: .03em; --between: .12em; --leading: 1.75;
      background: var(--bg); color: var(--ink); font: 16px/1.5 var(--font); text-align: left;
    }
    dialog {
      position: fixed; inset: 0; width: 100vw; height: 100dvh; max-width: none; max-height: none;
      margin: 0; padding: 0; border: 0; overflow: hidden;
    }
    dialog[open] { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; }
    dialog::backdrop { background: var(--bg, #fbf4e4); }
    .look[data-theme=blue] {
      --bg: #e7f0f6; --line: #bfd3df; --panel: #f6fafd; --sentence: #c7dfee; --soft: #4f6370;
    }
    .look[data-theme=dark] {
      color-scheme: dark;
      --bg: #1b2227; --ink: #e6e1d6; --soft: #a5b0b5; --line: #3a464d; --panel: #252e34;
      --sentence: #35434b; --word: #e8b03c; --word-ink: #1b2227; --hit: #ff7566; --go: #8fd0c6; --go-ink: #14201f;
    }
    .look[data-font=arial] { --font: Arial, Helvetica, sans-serif; }
    .look[data-font=trebuchet] { --font: "Trebuchet MS", sans-serif; }
    .look[data-spacing=normal] { --letter: 0; --between: 0; --leading: 1.6; }
    .look[data-spacing=widest] { --letter: .07em; --between: .26em; --leading: 2; }

    button, select { font: inherit; color: inherit; }
    button { cursor: pointer; border: 0; background: none; border-radius: 10px; }
    :focus-visible { outline: 3px solid var(--go); outline-offset: 2px; }
    .icon { width: 1.3em; height: 1.3em; flex: none; fill: none; stroke: currentColor; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .icon.solid { fill: currentColor; stroke: none; }

    header { padding: 14px 20px 0; }
    .row { display: flex; align-items: center; gap: 8px; }
    .where { display: flex; align-items: center; gap: 6px; min-width: 0; padding: 8px 10px; margin-left: -10px; font-weight: 700; }
    .where span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .count { color: var(--soft); white-space: nowrap; font-variant-numeric: tabular-nums; }
    .push { flex: 1; }
    .quiet { display: flex; align-items: center; gap: 8px; padding: 8px 12px; color: var(--soft); }
    [hidden] { display: none !important; }
    .quiet:hover, .where:hover { background: var(--panel); color: var(--ink); }
    .track { display: flex; gap: 4px; margin-top: 4px; }
    .track button { flex: 1 1 0; min-width: 10px; height: 24px; padding: 9px 0; border-radius: 4px; }
    .track i { display: block; height: 6px; border-radius: 3px; background: var(--line); overflow: hidden; }
    .track b { display: block; height: 100%; background: var(--go); }

    .stage { overflow-y: auto; overscroll-behavior: contain; padding: 24px; display: grid; outline: none; }
    .piece { width: 100%; max-width: calc(var(--size) * 25); margin: auto; animation: arrive .18s ease-out; will-change: transform; }
    @keyframes arrive { from { opacity: 0; transform: translateY(8px); } }
    @media (prefers-reduced-motion: reduce) { .piece { animation: none; } }
    .piece p, .piece h1, .piece h2, .piece h3 { margin: 0; letter-spacing: var(--letter); word-spacing: var(--between); overflow-wrap: break-word; }
    .piece p { font-size: var(--size); line-height: var(--leading); }
    .piece p + p { margin-top: .7em; }
    .piece h1 { font-size: calc(var(--size) * 1.55); line-height: 1.35; text-wrap: balance; }
    .piece h2 { font-size: calc(var(--size) * 1.2); line-height: 1.4; margin-bottom: .6em; text-wrap: balance; }
    .piece h3 { font-size: var(--size); line-height: 1.4; margin-bottom: .5em; color: var(--soft); }
    .li { display: grid; grid-template-columns: 1.6em minmax(0, 1fr); }
    .li > span:first-child { color: var(--soft); }
    .quote { padding-left: .8em; border-left: 4px solid var(--line); }
    .piece .note { font-size: calc(var(--size) * .8); color: var(--soft); margin-top: 1em; }
    .s { cursor: pointer; border-radius: 6px; -webkit-box-decoration-break: clone; box-decoration-break: clone; padding: .08em 0; }
    .s.on { background: var(--sentence); box-shadow: -.14em 0 0 var(--sentence), .14em 0 0 var(--sentence); }
    .w.on { background: var(--word); color: var(--word-ink); border-radius: 5px; box-shadow: 0 0 0 .1em var(--word); }
    .code-word { font-family: ui-monospace, Menlo, monospace; font-size: .88em; letter-spacing: 0; }

    figure { margin: 28px 0 0; }
    figure img { display: block; max-width: 100%; max-height: 46vh; margin: 0 auto; border-radius: 8px; background: #fff; }
    figcaption { margin-top: 10px; color: var(--soft); font-size: 16px; }
    details { margin-top: 28px; border: 1px solid var(--line); border-radius: 10px; background: var(--panel); }
    summary { padding: 12px 16px; cursor: pointer; color: var(--soft); }
    pre { margin: 0; padding: 16px; max-height: 44vh; overflow: auto; border-top: 1px solid var(--line); font: 15px/1.6 ui-monospace, Menlo, monospace; }
    .table { max-height: 46vh; overflow: auto; border-top: 1px solid var(--line); }
    table { border-collapse: collapse; font-size: 16px; }
    td { padding: 8px 14px; border-bottom: 1px solid var(--line); vertical-align: top; }
    tr:first-child td { font-weight: 700; }

    .choices { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 32px; }
    .big { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 52px; padding: 10px 22px; border: 2px solid var(--line); background: var(--panel); font-size: 18px; font-weight: 700; border-radius: 14px; }
    .big:hover { border-color: var(--go); }
    .big.go { background: var(--go); border-color: var(--go); color: var(--go-ink); }
    .big:disabled { opacity: .4; cursor: default; border-color: var(--line); }
    .plain { padding: 8px 0; margin-top: 20px; color: var(--soft); text-decoration: underline; text-underline-offset: 4px; }

    footer { padding: 12px 20px 22px; }
    .controls { display: grid; grid-template-columns: 1fr 1.25fr 1fr; gap: 12px; width: 100%; max-width: 560px; margin: 0 auto; }
    .message { min-height: 32px; text-align: center; color: var(--soft); }
    .message button { margin-left: 8px; color: var(--ink); font-weight: 700; text-decoration: underline; text-underline-offset: 4px; }

    .panel { position: absolute; top: 58px; width: min(470px, calc(100vw - 24px)); max-height: calc(100dvh - 80px); overflow-y: auto; padding: 18px; border: 1px solid var(--line); border-radius: 16px; background: var(--panel); box-shadow: 0 14px 40px rgb(0 0 0 / .18); z-index: 2; }
    .panel[hidden] { display: none; }
    .settings { right: 12px; display: grid; gap: 12px; }
    .parts { left: 12px; padding: 8px; }
    .parts button { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 12px; width: 100%; padding: 12px; text-align: left; }
    .parts button:hover { background: var(--bg); }
    .parts button[aria-current] { background: var(--sentence); font-weight: 700; }
    .parts small { font-size: 15px; color: var(--soft); font-weight: 400; }
    .field { display: grid; grid-template-columns: 112px minmax(0, 1fr); align-items: center; gap: 12px; line-height: 1.35; }
    .field > div:first-child { font-weight: 700; }
    .seg { display: flex; gap: 6px; }
    .seg button { flex: 1; min-height: 42px; padding: 6px 8px; border: 2px solid var(--line); background: var(--bg); }
    .seg button[aria-pressed=true] { border-color: var(--go); font-weight: 700; }
    .seg output { flex: 1.2; display: grid; place-items: center; font-variant-numeric: tabular-nums; }
    select { width: 100%; min-height: 42px; padding: 6px 10px; border: 2px solid var(--line); border-radius: 10px; background: var(--bg); }
    .check { display: flex; align-items: center; gap: 12px; cursor: pointer; }
    .check input { width: 22px; height: 22px; margin: 0; accent-color: var(--go); flex: none; }

    .bar { position: fixed; left: 50%; bottom: 18px; transform: translateX(-50%); z-index: 2147483647; display: flex; align-items: center; gap: 6px; max-width: calc(100vw - 16px); padding: 10px; border: 1px solid var(--line); border-radius: 18px; box-shadow: 0 10px 34px rgb(0 0 0 / .26); overflow: hidden; }
    .bar .done { position: absolute; left: 0; top: 0; height: 4px; background: var(--go); }
    .bar .go { display: flex; align-items: center; justify-content: center; gap: 8px; min-width: 116px; min-height: 46px; padding: 8px 16px; background: var(--go); color: var(--go-ink); font-weight: 700; border-radius: 12px; }
    .bar .tool { display: flex; align-items: center; gap: 7px; min-width: 44px; min-height: 46px; justify-content: center; padding: 8px 10px; color: var(--ink); white-space: nowrap; }
    .bar .tool:hover { background: var(--panel); }
    .bar .tool:disabled { opacity: .4; cursor: default; }
    .bar .gap { width: 1px; height: 28px; background: var(--line); margin: 0 4px; flex: none; }
    .bar output { min-width: 40px; text-align: center; font-variant-numeric: tabular-nums; }
    .bar [hidden] { display: none; }
    @media (max-width: 480px) { .bar .gap, .bar .speed { display: none; } .bar .go { min-width: 100px; } }

    .speed-read { --big: min(calc(var(--size) * 2.6), 17vw, 11vh); --spot: 38%; }
    .speed-read .title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 8px 0; font-weight: 700; }
    .speed-read .track i { flex: 1; margin: 9px 0; }
    .speed-read header { transition: opacity .2s; }
    .speed-read.playing header:not(:hover, :focus-within) { opacity: .4; }
    .words { display: grid; grid-template-rows: minmax(0, 1fr) auto auto minmax(0, 1.6fr); width: 100%; max-width: 960px; min-height: 0; margin: 0 auto; outline: none; }
    .lane { position: relative; grid-row: 2; height: calc(var(--big) * 2.8); border-block: 3px solid var(--line); overflow: hidden; }
    .lane::before, .lane::after { content: ''; position: absolute; left: var(--spot); width: 4px; height: 17%; margin-left: -2px; background: var(--line); }
    .lane::before { top: 0; }
    .lane::after { bottom: 0; }
    .flash { position: absolute; left: var(--spot); top: 50%; font-size: var(--big); line-height: 1.3; letter-spacing: var(--letter); white-space: pre; }
    .flash b { color: var(--hit); font-weight: inherit; }
    .under { grid-row: 3; display: flex; align-items: center; gap: 10px; line-height: 1.3; padding: 8px 20px; color: var(--soft); font-variant-numeric: tabular-nums; }
    .under output { min-width: 78px; text-align: center; white-space: nowrap; color: var(--ink); }
    .under button { flex: none; min-width: 44px; min-height: 44px; font-size: 20px; border: 2px solid var(--line); background: var(--panel); }
    .under button:disabled { opacity: .4; cursor: default; }
    .whole { grid-row: 4; margin: 0; padding: 14px 20px; overflow-y: auto; font-size: calc(var(--size) * .8); line-height: var(--leading); letter-spacing: var(--letter); word-spacing: var(--between); }
    .playing .whole { visibility: hidden; }
    .speed-read .check { justify-content: center; width: fit-content; min-height: 32px; margin: 0 auto 12px; }
    @media (max-width: 1000px) { .bar .tool span { display: none; } }
    @media (max-width: 760px) { .quiet span { display: none; } }

    @media (max-width: 560px) {
      .quiet span { display: none; }
      .stage { padding: 16px 20px; }
      .big { padding: 10px 12px; font-size: 16px; }
    }
  `;

  // ---------- The reader itself ----------

  let app = null;

  async function open(source, startWord) {
    const settings = { ...DEFAULTS, ...(await store.get('settings')) };
    const places = (await store.get('places')) || {};
    const saved = source.place ? places[source.place] : null;

    let doc = buildDocument(source, settings.amount);
    let at = 0;
    let view = doc.words < 5 ? 'empty' : 'piece';
    let playing = false;
    let run = 0; // goes up each time speech starts or stops, so old events are ignored
    let heard = null; // { at, k }: the sentence to pick up from after a pause
    let resumeAfterCheck = false;
    let waiting = false; // true while the voice is getting ready
    let lines = []; // what can be spoken on this screen
    let voices = [];

    const host = h('div', { 'data-focus-reader': true });
    const shadow = host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS_TEXT);
    shadow.adoptedStyleSheets = [sheet];

    // --- fixed parts of the screen ---
    const whereText = h('span');
    const where = h('button', { class: 'where', 'aria-haspopup': true, 'aria-expanded': 'false', onclick: () => togglePanel(partsPanel, where) }, whereText, icon('down'));
    const count = h('span', { class: 'count' });
    const settingsButton = h('button', { class: 'quiet', 'aria-label': 'Settings', 'aria-expanded': 'false', onclick: () => togglePanel(settingsPanel, settingsButton) }, icon('sliders'), h('span', {}, 'Settings'));
    const closeButton = h('button', { class: 'quiet', 'aria-label': 'Close', onclick: () => close() }, icon('close'), h('span', {}, 'Close'));
    const pageButton = h('button', { class: 'quiet', 'aria-label': 'Read on the page', onclick: () => switchTo('page', settings, doc.pieces[at].start) }, icon('page'), h('span', {}, 'Read on the page'));
    const speedButton = h('button', { class: 'quiet', 'aria-label': 'Speed read', onclick: () => switchTo('speed', settings, doc.pieces[at].start, source) }, icon('bolt'), h('span', {}, 'Speed read'));
    speedButton.hidden = view === 'empty';
    pageButton.hidden = location.protocol === 'chrome-extension:' || view === 'empty';
    const track = h('div', { class: 'track' });
    const stage = h('div', { class: 'stage', tabindex: '-1' });
    const message = h('div', { class: 'message', role: 'status' });
    const backButton = h('button', { class: 'big', onclick: () => back() }, icon('back'), 'Back');
    const listenButton = h('button', { class: 'big go', onclick: () => (playing ? pause() : listen()) });
    const nextButton = h('button', { class: 'big', onclick: () => next() }, 'Next', icon('next'));
    const partsPanel = h('div', { class: 'panel parts', hidden: true });
    const settingsPanel = h('div', { class: 'panel settings', hidden: true });
    const dialog = h(
      'dialog',
      { class: 'look', 'aria-label': 'Focus Reader' },
      h('header', {}, h('div', { class: 'row' }, where, count, h('div', { class: 'push' }), speedButton, pageButton, settingsButton, closeButton), track),
      stage,
      h('footer', {}, message, h('div', { class: 'controls' }, backButton, listenButton, nextButton)),
      partsPanel,
      settingsPanel
    );
    shadow.append(dialog);

    // --- drawing ---

    function sentenceSpan(words) {
      const spans = words.map((word) => {
        const span = h('span', { class: 'w' });
        for (const piece of word.runs) {
          let node = document.createTextNode(piece.s);
          if (piece.c) node = h('span', { class: 'code-word' }, node);
          if (piece.b) node = h('b', {}, node);
          span.append(node);
        }
        return span;
      });
      const k = lines.length;
      const el = h('span', {
        class: 's',
        onclick: () => {
          if (shadow.getSelection?.()?.toString() || getSelection().toString()) return;
          speak(k);
        },
      });
      spans.forEach((span, i) => el.append(i ? ' ' : '', span));

      lines.push({ el, spans, ...spokenLine(words) });
      return el;
    }

    function extra(block) {
      if (block.kind === 'image') {
        return h('figure', {}, h('img', { src: block.src, alt: block.alt }), block.caption && h('figcaption', {}, block.caption));
      }
      if (block.kind === 'code') {
        return h('details', {}, h('summary', {}, 'There is code here. You can skip it.'), h('pre', {}, block.code));
      }
      return h(
        'details',
        {},
        h('summary', {}, 'There is a table here. Open it to look.'),
        h('div', { class: 'table' }, h('table', {}, block.rows.map((row) => h('tr', {}, row.map((cell) => h('td', {}, cell))))))
      );
    }

    function minutes(words) {
      const m = Math.max(1, Math.round(words / (165 * settings.rate)));
      return m === 1 ? 'about 1 minute' : `about ${m} minutes`;
    }

    function drawPiece() {
      const piece = doc.pieces[at];
      const box = h('div', { class: 'piece' });
      if (piece.title) {
        box.append(h('h1', {}, sentenceSpan(wordsFromText(piece.title))));
        const partCount = doc.parts.length;
        box.append(h('p', { class: 'note' }, `${partCount === 1 ? '1 part' : `${partCount} short parts`}, ${minutes(doc.words)} to listen.`));
      }
      if (piece.heading) {
        box.append(h(piece.heading.big ? 'h2' : 'h3', {}, sentenceSpan(wordsFromText(piece.heading.text))));
      }
      for (const para of piece.paras) {
        const body = para.sentences.flatMap((s, i) => (i ? [' ', sentenceSpan(s)] : [sentenceSpan(s)]));
        box.append(
          para.kind === 'li'
            ? h('p', { class: 'li' }, h('span', {}, para.marker || ''), h('span', {}, body))
            : h('p', { class: para.kind === 'quote' ? 'quote' : null }, body)
        );
      }
      box.append(...piece.extras.map(extra));
      return box;
    }

    // Short parts have no checkpoint, so count only the ones that do.
    const hasCheckpoint = (part) => part.count >= 3;

    function drawCheckIn() {
      const index = doc.pieces[at].part;
      const number = doc.parts.slice(0, index + 1).filter(hasCheckpoint).length;
      return h(
        'div',
        { class: 'piece' },
        h('h1', {}, sentenceSpan(wordsFromText(`Checkpoint ${number}`))),
        h(
          'div',
          { class: 'choices' },
          h('button', { class: 'big', onclick: () => goTo(doc.parts[index].first, resumeAfterCheck) }, icon('back'), 'Go back'),
          h('button', { class: 'big go', onclick: () => leaveCheckIn() }, 'Continue', icon('next'))
        ),
        h('button', { class: 'plain', onclick: () => { change('checkIn', false); leaveCheckIn(); } }, 'Turn off checkpoints')
      );
    }

    function drawEnd() {
      return h(
        'div',
        { class: 'piece' },
        h('h1', {}, 'You finished it.'),
        doc.leftOut.length > 0 && h('p', { class: 'note' }, `Left out: ${doc.leftOut.join(', ')}. You can find that on the page itself.`),
        h(
          'div',
          { class: 'choices' },
          h('button', { class: 'big go', onclick: () => close() }, 'Close'),
          h('button', { class: 'big', onclick: () => goTo(0) }, 'Start over')
        )
      );
    }

    function drawEmpty() {
      const canPaste = Boolean(globalThis.chrome?.runtime?.id);
      const isPdf = document.contentType === 'application/pdf' || document.querySelector('embed[type="application/pdf"]');
      return h(
        'div',
        { class: 'piece' },
        h('h2', {}, isPdf ? 'This is a PDF.' : 'I couldn’t find an article here.'),
        h('p', {}, isPdf ? 'Close this and copy the text you want. Then open Focus Reader again and press the button below.' : 'Close this, highlight the text you want, then open Focus Reader again.'),
        h(
          'div',
          { class: 'choices' },
          canPaste && h('button', { class: 'big go', onclick: () => { chrome.runtime.sendMessage('paste'); close(); } }, isPdf ? 'Paste the text' : 'Paste text instead'),
          h('button', { class: 'big', onclick: () => close() }, 'Close')
        )
      );
    }

    function render() {
      lines = [];
      const draw = { piece: drawPiece, checkIn: drawCheckIn, end: drawEnd, empty: drawEmpty }[view];
      stage.replaceChildren(draw());
      stage.scrollTop = 0;

      const piece = doc.pieces[at];
      const part = doc.parts[piece.part];
      whereText.textContent = view === 'end' ? 'Finished' : part.name;
      count.textContent = view === 'piece' ? `${at - part.first + 1} of ${part.count}` : '';
      where.hidden = view === 'empty';
      dialog.querySelector('.controls').style.visibility = view === 'piece' ? '' : 'hidden';
      backButton.disabled = view === 'piece' && at === 0;

      track.replaceChildren(
        ...(view === 'empty' ? [] : doc.parts).map((p, i) => {
          const done = view === 'end' ? p.count : Math.max(0, Math.min(p.count, at - p.first + 1));
          const fill = h('b');
          fill.style.width = `${(done / p.count) * 100}%`;
          const button = h('button', { title: p.name, 'aria-label': `Go to ${p.name}`, onclick: () => goTo(p.first, playing) }, h('i', {}, fill));
          button.style.flexGrow = p.count;
          return button;
        })
      );
      partsPanel.replaceChildren(
        ...doc.parts.map((p, i) =>
          h(
            'button',
            { 'aria-current': i === piece.part ? 'true' : null, onclick: () => { closePanels(); goTo(p.first, playing); } },
            h('span', {}, p.name),
            h('small', {}, at >= p.first + p.count || view === 'end' ? 'Done' : `${p.count} ${p.count === 1 ? 'piece' : 'pieces'}`)
          )
        )
      );
      drawListenButton();
      remember();
      if (!playing && view === 'piece') kokoro.prepare([...lines.slice(0, 1), ...upcoming(0)], settings);
    }

    function drawListenButton() {
      listenButton.replaceChildren(icon(playing ? 'pause' : 'play'), playing ? 'Pause' : 'Listen');
    }

    function say(text, action, onaction) {
      message.replaceChildren(text, action ? h('button', { onclick: onaction }, action) : '');
    }

    function remember() {
      if (!source.place || view === 'empty') return;
      if (view === 'end' || at === 0) delete places[source.place];
      else places[source.place] = { word: doc.pieces[at].start, when: Date.now() };
      savePlaces(places);
    }

    function pieceAtWord(word) {
      let found = 0;
      doc.pieces.forEach((p, i) => {
        if (p.start <= word) found = i;
      });
      return found;
    }

    // --- moving around ---

    function goTo(index, keepPlaying = false) {
      stopSpeech();
      heard = null;
      view = index >= doc.pieces.length ? 'end' : 'piece';
      at = Math.min(index, doc.pieces.length - 1);
      say('');
      render();
      if (keepPlaying && view === 'piece') speak(0);
    }

    function next() {
      if (view === 'checkIn') return leaveCheckIn();
      if (view !== 'piece') return undefined;
      const piece = doc.pieces[at];
      const part = doc.parts[piece.part];
      const lastOfPart = at === part.first + part.count - 1;
      if (settings.checkIn && lastOfPart && hasCheckpoint(part)) {
        const wasPlaying = playing;
        stopSpeech();
        resumeAfterCheck = wasPlaying;
        view = 'checkIn';
        say('');
        render();
        if (wasPlaying) speak(0);
        return undefined;
      }
      return goTo(at + 1, playing);
    }

    function leaveCheckIn() {
      goTo(at + 1, resumeAfterCheck);
    }

    function back() {
      if (view === 'checkIn') goTo(at, false);
      else if (at > 0) goTo(at - 1, playing);
    }

    // --- reading out loud ---

    function loadVoices() {
      voices = listVoices();
      drawSettings();
    }

    const chosenVoice = () => voices.find((v) => v.voiceURI === settings.voice) || voices[0] || null;

    function clearMarks() {
      for (const el of stage.querySelectorAll('.on')) el.classList.remove('on');
    }

    // The sentences that come after this one, so the voice can get them ready.
    function upcoming(k) {
      const list = lines.slice(k + 1, k + 3);
      const piece = view === 'piece' && list.length < 2 ? doc.pieces[at + 1] : null;
      const words = piece && (piece.heading ? wordsFromText(piece.heading.text) : piece.paras[0]?.sentences[0]);
      if (words) list.push(spokenLine(words));
      return list.filter((line) => /[\p{L}\p{N}]/u.test(line.text));
    }

    function stopSpeech() {
      run += 1;
      playing = false;
      if (waiting) say('');
      waiting = false;
      hush();
      clearMarks();
      drawListenButton();
    }

    function pause() {
      const k = heard?.k ?? 0;
      stopSpeech();
      heard = { at, k };
    }

    function listen() {
      speak(heard && heard.at === at ? heard.k : 0);
    }

    function speak(from) {
      if (!synth && !kokoro.voice(settings)) {
        say('This browser can’t read out loud.');
        return;
      }
      const wasBusy = synth?.speaking || synth?.pending;
      stopSpeech();
      const mine = run;
      playing = true;
      say('');
      drawListenButton();

      const sayLine = (k) => {
        if (mine !== run) return;
        clearMarks();
        if (k >= lines.length) {
          finishedPiece(mine);
          return;
        }
        const line = lines[k];
        heard = { at, k };
        if (!/[\p{L}\p{N}]/u.test(line.text)) {
          sayLine(k + 1);
          return;
        }
        line.el.classList.add('on');
        line.el.scrollIntoView({ block: 'nearest' });

        utter(line, settings, {
          word: (w) => {
            if (mine !== run) return;
            for (const el of line.el.querySelectorAll('.w.on')) el.classList.remove('on');
            line.spans[w].classList.add('on');
          },
          end: () => sayLine(k + 1),
          fail: (text) => {
            if (mine !== run) return;
            stopSpeech();
            say(text);
          },
          wait: () => {
            if (mine !== run) return;
            waiting = true;
            say('Getting the voice ready…');
          },
          start: () => {
            if (waiting) say('');
            waiting = false;
          },
          note: (text) => {
            drawSettings();
            say(text);
          },
          taken: () => {
            if (mine === run) pause();
          },
        }, upcoming(k));
      };
      // Chrome can drop speech that starts in the same moment as a cancel.
      if (wasBusy) setTimeout(() => sayLine(from), 80);
      else sayLine(from);
    }

    function finishedPiece(mine) {
      heard = null;
      if (view === 'checkIn' || !settings.autoNext) {
        playing = false;
        drawListenButton();
        return;
      }
      const hasPicture = doc.pieces[at].extras.some((x) => x.kind === 'image');
      setTimeout(() => {
        if (mine === run) next();
      }, hasPicture ? 4000 : 450);
    }

    // --- settings ---

    function change(key, value) {
      settings[key] = value;
      store.set('settings', settings);
      if (key === 'amount') {
        const word = doc.pieces[at].start;
        const wasPlaying = playing;
        doc = buildDocument(source, value);
        goTo(pieceAtWord(word), wasPlaying);
      } else if ((key === 'rate' || key === 'voice') && playing) {
        speak(heard?.k ?? 0);
      }
      applyLook();
      drawSettings();
    }

    function applyLook() {
      dialog.dataset.theme = settings.theme;
      dialog.dataset.font = settings.font;
      dialog.dataset.spacing = settings.spacing;
      dialog.style.setProperty('--size', `${settings.size}px`);
    }

    function drawSettings() {
      const focused = shadow.activeElement?.dataset?.key;
      const field = (label, control) => h('div', { class: 'field', role: 'group', 'aria-label': label }, h('div', {}, label), control);
      const pick = (label, key, options) =>
        field(label, h('div', { class: 'seg' }, options.map(([value, name]) =>
          h('button', { 'data-key': `${key}-${value}`, 'aria-pressed': String(settings[key] === value), onclick: () => change(key, value) }, name))));
      const step = (label, key, by, min, max, show) =>
        field(label, h('div', { class: 'seg' },
          h('button', { 'data-key': `${key}-less`, 'aria-label': `${label}: less`, onclick: () => change(key, Math.max(min, +(settings[key] - by).toFixed(2))) }, '−'),
          h('output', {}, show(settings[key])),
          h('button', { 'data-key': `${key}-more`, 'aria-label': `${label}: more`, onclick: () => change(key, Math.min(max, +(settings[key] + by).toFixed(2))) }, '+')));
      const check = (label, key) => {
        const input = h('input', { type: 'checkbox', 'data-key': key, onchange: (e) => change(key, e.target.checked) });
        input.checked = settings[key];
        return h('label', { class: 'check' }, input, label);
      };
      const macVoices = voices.map((v) => h('option', { value: v.voiceURI }, `${v.name} (${v.lang.replace('_', '-')})`));
      const voiceSelect = h('select', { 'data-key': 'voice', 'aria-label': 'Voice', onchange: (e) => change('voice', e.target.value) },
        kokoro.available() && h('optgroup', { label: 'Kokoro (natural)' }, KOKORO.map(([id, name]) => h('option', { value: `kokoro:${id}` }, name))),
        macVoices.length > 0 && h('optgroup', { label: 'Mac voices' }, macVoices));
      const chosen = kokoro.voice(settings) ? `kokoro:${kokoro.voice(settings)}` : chosenVoice()?.voiceURI;
      if (chosen) voiceSelect.value = chosen;

      settingsPanel.replaceChildren(
        step('Text size', 'size', 4, 20, 48, (v) => String(v)),
        pick('How much at once', 'amount', [['little', 'Little'], ['medium', 'Medium'], ['more', 'More']]),
        pick('Spacing', 'spacing', [['normal', 'Normal'], ['wide', 'Wide'], ['widest', 'Widest']]),
        pick('Color', 'theme', [['cream', 'Cream'], ['blue', 'Blue'], ['dark', 'Dark']]),
        pick('Font', 'font', [['verdana', 'Verdana'], ['arial', 'Arial'], ['trebuchet', 'Trebuchet']]),
        step('Voice speed', 'rate', 0.1, 0.6, 2, (v) => `${v.toFixed(1)}×`),
        (voices.length > 0 || kokoro.available()) && field('Voice', voiceSelect),
        check('Go to the next piece by itself while listening', 'autoNext'),
        check('Stop at checkpoints', 'checkIn')
      );
      if (focused) settingsPanel.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
    }

    function togglePanel(panel, button) {
      const show = panel.hidden;
      closePanels();
      panel.hidden = !show;
      button.setAttribute('aria-expanded', String(show));
    }
    function closePanels() {
      const wasOpen = !partsPanel.hidden || !settingsPanel.hidden;
      partsPanel.hidden = true;
      settingsPanel.hidden = true;
      where.setAttribute('aria-expanded', 'false');
      settingsButton.setAttribute('aria-expanded', 'false');
      return wasOpen;
    }

    // --- keys, opening and closing ---

    dialog.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!closePanels()) close();
        return;
      }
      if (e.target.closest?.('.panel, summary')) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        next();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        back();
      } else if (e.key === ' ' && !e.target.closest?.('button')) {
        e.preventDefault();
        if (view === 'piece') playing ? pause() : listen();
      }
    });
    for (const type of ['keyup', 'keypress']) dialog.addEventListener(type, (e) => e.stopPropagation());
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      if (!closePanels()) close();
    });
    dialog.addEventListener('close', () => close());
    dialog.addEventListener('click', (e) => {
      // Changing a setting redraws the panel, so look at where the click started, not where it is now.
      const inside = (selector) => e.composedPath().some((node) => node.matches?.(selector));
      if (!inside('.panel, .where, .quiet')) closePanels();
      // After a mouse click, give the keyboard back to the page so Space means play or pause.
      if (e.detail > 0 && !inside('.panel, summary')) stage.focus({ preventScroll: true });
    });

    const oldOverflow = document.documentElement.style.overflow;
    const onVoices = () => loadVoices();

    function close() {
      if (!app) return;
      app = null;
      stopSpeech();
      synth?.removeEventListener('voiceschanged', onVoices);
      removeEventListener('pagehide', close);
      document.documentElement.style.overflow = oldOverflow;
      if (dialog.open) dialog.close();
      host.remove();
    }

    app = { close };
    document.documentElement.append(host);
    document.documentElement.style.overflow = 'hidden';
    synth?.addEventListener('voiceschanged', onVoices);
    addEventListener('pagehide', close);
    applyLook();
    loadVoices();
    const wanted = startWord ?? saved?.word;
    if (wanted && view === 'piece') at = pieceAtWord(wanted);
    render();
    if (at > 0 && startWord == null) say('You left off here.', 'Start over', () => goTo(0));
    dialog.showModal();
    stage.focus({ preventScroll: true });
  }


  // ---------- Reading on the page itself ----------
  // The page is never edited. The browser paints the highlight on top of the text.

  const PAGE_CSS = `
    ::highlight(focus-reader-sentence) { background-color: #fbe6b0; color: #26323a; }
    ::highlight(focus-reader-sentence-dark) { background-color: #3d4d56; color: #f4f0e6; }
    ::highlight(focus-reader-word) { background-color: #ffc233; color: #1b2227; }
  `;

  const rangeOf = (first, last) => {
    const range = new Range();
    range.setStart(...first.from);
    range.setEnd(...last.to);
    return range;
  };

  // True when the text here is light, which means the page behind it is dark.
  function isLightText(el) {
    const [r, g, b] = (getComputedStyle(el).color.match(/[\d.]+/g) || [0, 0, 0]).map(Number);
    return /^rgb/.test(getComputedStyle(el).color) && r * 0.3 + g * 0.59 + b * 0.11 > 150;
  }

  function scrollerOf(el) {
    for (let node = el; node && node !== document.body && node !== document.documentElement; node = node.parentElement) {
      if (node.scrollHeight > node.clientHeight + 4 && /auto|scroll|overlay/.test(getComputedStyle(node).overflowY)) return node;
    }
    return document.scrollingElement || document.documentElement;
  }

  async function openOnPage(source, startWord) {
    const settings = { ...DEFAULTS, ...(await store.get('settings')) };
    const places = (await store.get('places')) || {};
    let sentences = pageSentences(source);
    if (!sentences.length || !CSS.highlights) {
      await open(source, startWord);
      return;
    }

    let at = 0;
    let playing = false;
    let run = 0;
    let following = true; // goes off when you scroll away yourself
    let waiting = false; // true while the voice is getting ready

    const marks = {
      light: new Highlight(),
      dark: new Highlight(),
      word: new Highlight(),
    };
    marks.word.priority = 1;
    CSS.highlights.set('focus-reader-sentence', marks.light);
    CSS.highlights.set('focus-reader-sentence-dark', marks.dark);
    CSS.highlights.set('focus-reader-word', marks.word);
    const pageSheet = new CSSStyleSheet();
    pageSheet.replaceSync(PAGE_CSS);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, pageSheet];

    // --- the small bar at the bottom ---
    const host = h('div', { 'data-focus-reader': true });
    const shadow = host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS_TEXT);
    shadow.adoptedStyleSheets = [sheet];

    const tool = (name, label, onclick, showLabel = true) =>
      h('button', { class: 'tool', 'aria-label': label, title: label, onclick }, icon(name), showLabel && h('span', {}, label));
    const done = h('div', { class: 'done' });
    const listenButton = h('button', { class: 'go', onclick: () => (playing ? stop() : start()) });
    const backButton = tool('back', 'Back one sentence', () => move(-1), false);
    const nextButton = tool('next', 'Next sentence', () => move(1), false);
    const spotButton = h('button', { class: 'tool', onclick: () => { following = true; drawBar(); follow(sentenceRange(at), true); } }, 'Back to my spot');
    const soundButton = h('button', { class: 'tool', onclick: () => change('sound', !settings.sound) });
    const speed = h('output', {});
    const bar = h(
      'div',
      { class: 'look bar', role: 'toolbar', 'aria-label': 'Focus Reader' },
      done,
      backButton,
      listenButton,
      nextButton,
      spotButton,
      h('div', { class: 'gap' }),
      h('button', { class: 'tool speed', 'aria-label': 'Slower', title: 'Slower', onclick: () => change('rate', Math.max(0.6, +(settings.rate - 0.1).toFixed(1))) }, '−'),
      h('div', { class: 'speed' }, speed),
      h('button', { class: 'tool speed', 'aria-label': 'Faster', title: 'Faster', onclick: () => change('rate', Math.min(2, +(settings.rate + 0.1).toFixed(1))) }, '+'),
      soundButton,
      h('div', { class: 'gap' }),
      tool('bolt', 'Speed read', () => switchTo('speed', settings, sentences[at].start)),
      tool('card', 'Focus mode', () => switchTo('focus', settings, sentences[at].start)),
      tool('close', 'Close', () => close(), false)
    );
    bar.dataset.theme = settings.theme;
    bar.dataset.font = settings.font;
    shadow.append(bar);

    function drawBar() {
      const finished = !playing && at === sentences.length - 1;
      listenButton.replaceChildren(icon(playing ? 'pause' : 'play'), waiting ? 'Getting ready…' : playing ? 'Pause' : settings.sound ? 'Listen' : 'Start');
      soundButton.replaceChildren(icon(settings.sound ? 'sound' : 'quiet'), h('span', {}, settings.sound ? 'Sound on' : 'Sound off'));
      soundButton.setAttribute('aria-label', settings.sound ? 'Sound on' : 'Sound off');
      speed.textContent = `${settings.rate.toFixed(1)}×`;
      spotButton.hidden = following;
      backButton.disabled = at === 0;
      nextButton.disabled = at === sentences.length - 1;
      done.style.width = `${((at + (finished ? 1 : 0)) / sentences.length) * 100}%`;
    }

    function change(key, value) {
      settings[key] = value;
      store.set('settings', settings);
      if (playing) start();
      drawBar();
    }

    // --- painting and scrolling ---

    const sentenceRange = (k) => rangeOf(sentences[k].words[0], sentences[k].words.at(-1));

    // Some sites redraw their text while you read. If so, find the sentences again.
    function refresh() {
      if (sentences[at].words[0].from[0].isConnected) return true;
      const again = pageSentences(readPage({ useSelection: false }));
      if (again.length <= at) return false;
      sentences = again;
      return true;
    }

    function clearMarks() {
      for (const mark of Object.values(marks)) mark.clear();
    }

    function paint(k) {
      clearMarks();
      const range = sentenceRange(k);
      const el = range.startContainer.parentElement;
      (isLightText(el) ? marks.dark : marks.light).add(range);
      return range;
    }

    function follow(range, always = false) {
      const spot = range.getClientRects()[0];
      if (!spot || !spot.height) return;
      const scroller = scrollerOf(range.startContainer.parentElement);
      const whole = scroller === document.scrollingElement;
      const top = whole ? 0 : scroller.getBoundingClientRect().top;
      const height = whole ? innerHeight : scroller.clientHeight;
      const y = spot.top - top;
      const comfortable = y > height * 0.12 && y < height * 0.62;
      if (comfortable && !always) {
        if (!following) {
          following = true;
          drawBar();
        }
        return;
      }
      if (!following) return;
      const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
      scroller.scrollBy({ top: y - height * 0.3, behavior: calm ? 'instant' : 'smooth' });
    }

    function remember() {
      if (!source.place) return;
      if (at === 0 || at === sentences.length - 1) delete places[source.place];
      else places[source.place] = { word: sentences[at].start, when: Date.now() };
      savePlaces(places);
    }

    function show(k, scroll = true) {
      at = k;
      if (!refresh()) return;
      const range = paint(at);
      if (scroll) follow(range);
      remember();
      drawBar();
      if (!playing && settings.sound) kokoro.prepare(sentences.slice(at, at + 2), settings);
    }

    // --- walking through the text ---

    function stop() {
      run += 1;
      playing = false;
      waiting = false;
      hush();
      marks.word.clear();
      drawBar();
    }

    function start() {
      const wasBusy = synth && (synth.speaking || synth.pending);
      stop();
      const mine = run;
      const isCurrent = () => mine === run;
      playing = true;
      following = true;

      const go = (k) => {
        if (!isCurrent()) return;
        if (k >= sentences.length) {
          stop();
          return;
        }
        show(k);
        const line = sentences[at];
        const on = {
          word: (w) => {
            if (!isCurrent()) return;
            marks.word.clear();
            const range = rangeOf(line.words[w], line.words[w]);
            marks.word.add(range);
            follow(range);
          },
          end: () => go(k + 1),
          fail: () => {
            // No voice available: keep walking without sound instead of stopping.
            if (!isCurrent()) return;
            settings.sound = false;
            start();
          },
          wait: () => {
            if (!isCurrent()) return;
            waiting = true;
            drawBar();
          },
          start: () => {
            waiting = false;
            if (isCurrent()) drawBar();
          },
          note: () => {},
          taken: () => {
            if (isCurrent()) stop();
          },
        };
        if (settings.sound && (synth || kokoro.voice(settings))) utter(line, settings, on, sentences.slice(at + 1, at + 3));
        else walkQuietly(line, settings, on, isCurrent);
      };
      if (wasBusy) setTimeout(() => go(at), 80);
      else go(at);
    }

    function jump(k) {
      const wasPlaying = playing;
      if (wasPlaying) stop();
      following = true;
      show(Math.max(0, Math.min(sentences.length - 1, k)));
      if (wasPlaying) start();
    }
    const move = (by) => jump(at + by);

    function sentenceAt(range) {
      return sentences.findIndex(({ words }) => {
        try {
          return range.comparePoint(...words.at(-1).to) >= 0 && range.comparePoint(...words[0].from) <= 0;
        } catch {
          return false;
        }
      });
    }

    // --- clicks and keys on the page ---

    const isOurs = (e) => e.composedPath().includes(host);

    // Click a sentence to move there. Links and buttons keep working as normal.
    function onClick(e) {
      if (isOurs(e)) {
        if (e.detail > 0) shadow.activeElement?.blur();
        return;
      }
      if (e.button !== 0 || e.defaultPrevented || !getSelection().isCollapsed) return;
      if (e.target.closest?.('a,button,input,select,textarea,summary,label,[role=button],[contenteditable]')) return;
      const caret = document.caretPositionFromPoint?.(e.clientX, e.clientY);
      if (!caret) return;
      const point = new Range();
      point.setStart(caret.offsetNode, caret.offset);
      const k = sentenceAt(point);
      if (k < 0) return;
      const hit = [...sentenceRange(k).getClientRects()].some(
        (box) => e.clientX >= box.left - 4 && e.clientX <= box.right + 4 && e.clientY >= box.top - 4 && e.clientY <= box.bottom + 4
      );
      if (hit) jump(k);
    }

    function onKey(e) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const from = e.composedPath()[0];
      if (from.closest?.('input,textarea,select,[contenteditable]')) return;
      if (e.key === ' ' && isOurs(e)) return;
      const action = { ' ': () => (playing ? stop() : start()), ArrowRight: () => move(1), ArrowLeft: () => move(-1), Escape: () => close() }[e.key];
      if (!action) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      action();
    }

    function onScrollAway(e) {
      if (!following || !playing || isOurs(e)) return;
      following = false;
      drawBar();
    }

    function close() {
      if (!app) return;
      app = null;
      stop();
      for (const name of ['sentence', 'sentence-dark', 'word']) CSS.highlights.delete(`focus-reader-${name}`);
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== pageSheet);
      document.removeEventListener('click', onClick);
      removeEventListener('keydown', onKey, true);
      removeEventListener('wheel', onScrollAway);
      removeEventListener('touchmove', onScrollAway);
      removeEventListener('pagehide', close);
      host.remove();
    }

    app = { close };
    document.documentElement.append(host);
    document.addEventListener('click', onClick);
    addEventListener('keydown', onKey, true);
    addEventListener('wheel', onScrollAway, { passive: true });
    addEventListener('touchmove', onScrollAway, { passive: true });
    addEventListener('pagehide', close);
    synth?.getVoices(); // wakes up the voice list so the first press is quick

    // Where to begin: the place you came from, the text you highlighted, or where you left off.
    const selection = getSelection();
    const picked = selection && !selection.isCollapsed ? sentenceAt(selection.getRangeAt(0)) : -1;
    const word = startWord ?? places[source.place]?.word;
    let first = 0;
    if (startWord == null && picked >= 0) {
      first = picked;
      selection.removeAllRanges();
    } else if (word) {
      first = sentences.findLastIndex((x) => x.start <= word);
    }
    show(first, first > 0);
  }

  // ---------- Speed reading: one word at a time, always in the same spot ----------
  // Silent on purpose. One letter in each word is red and never moves, so your eyes can stay still.

  const SLOWEST = 100;
  const FASTEST = 900;
  const CLIMB_EVERY = 15000; // with "Speed up as I go", 50 more words a minute this often

  // The words to flash for one sentence. Long joined words are split so each part is easy to catch.
  function flashWords(line) {
    return line.said
      .flatMap((word) => word.split(word.length > 14 ? /(?<=[—–/-])(?=[\p{L}\p{N}])/u : /(?<=—)(?=\S)/u))
      .filter((word) => word.trim());
  }

  // Splits a word around the letter your eyes should rest on, a little left of the middle.
  function aroundFocus(word) {
    const letters = word.match(/\P{M}\p{M}*/gu) || [word];
    const real = letters.map((letter) => /[\p{L}\p{N}]/u.test(letter));
    const count = real.filter(Boolean).length;
    const into = count < 2 ? 0 : count < 6 ? 1 : count < 10 ? 2 : count < 14 ? 3 : 4;
    const spot = Math.min(letters.length - 1, Math.max(0, real.indexOf(true)) + into);
    return [letters.slice(0, spot).join(''), letters[spot], letters.slice(spot + 1).join('')];
  }

  // How long a word stays, compared with a short plain one.
  function holdFor(word, endsSentence) {
    const long = Math.min(0.5, Math.max(0, word.length - 7) * 0.07);
    return 1 + long + (endsSentence ? 1.2 : /[,;:—.!?…)]["”’]*$/.test(word) ? 0.5 : 0);
  }

  async function openSpeedRead(source, startWord) {
    const settings = { ...DEFAULTS, ...(await store.get('settings')) };
    const places = (await store.get('places')) || {};
    let total = 0;
    let holds = 0;
    const lines = [];
    for (const { start, ...line } of pageSentences(source)) {
      const words = flashWords(line);
      if (!words.length) continue;
      lines.push({ start, words, before: total });
      total += words.length;
      words.forEach((word, i) => { holds += holdFor(word, i === words.length - 1); });
    }
    if (total < 5) {
      await open(source, startWord);
      return;
    }
    const usual = holds / total; // dividing by this keeps "300 wpm" true, pauses included

    let at = 0; // which sentence
    let w = 0; // which word in it
    let wpm = settings.wpm;
    let playing = false;
    let finished = false;
    let run = 0; // goes up each time it starts or stops, so old timers are ignored
    let climbed = 0; // reading time since the last speed-up

    const host = h('div', { 'data-focus-reader': true });
    const shadow = host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(CSS_TEXT);
    shadow.adoptedStyleSheets = [sheet];

    const quiet = (name, label, onclick) => h('button', { class: 'quiet', 'aria-label': label, onclick }, icon(name), h('span', {}, label));
    const before = h('span');
    const hit = h('b');
    const after = h('span');
    const flash = h('div', { class: 'flash', dir: 'auto' }, before, hit, after);
    const lane = h('div', { class: 'lane' }, flash);
    const whole = h('p', { class: 'whole' });
    const left = h('span');
    const slower = h('button', { 'aria-label': 'Slower', onclick: () => setSpeed(-50) }, '−');
    const speed = h('output', {});
    const faster = h('button', { 'aria-label': 'Faster', onclick: () => setSpeed(50) }, '+');
    const words = h('div', { class: 'words', tabindex: '-1' }, lane, h('div', { class: 'under' }, left, h('div', { class: 'push' }), slower, speed, faster), whole);
    const done = h('b');
    const climb = h('input', { type: 'checkbox', onchange: (e) => { settings.climb = e.target.checked; climbed = 0; store.set('settings', settings); } });
    climb.checked = settings.climb;
    const backButton = h('button', { class: 'big', onclick: () => move(-1) }, icon('back'), 'Back');
    const startButton = h('button', { class: 'big go', onclick: () => (playing ? pause() : start()) });
    const nextButton = h('button', { class: 'big', onclick: () => move(1) }, 'Next', icon('next'));
    const dialog = h(
      'dialog',
      { class: 'look speed-read', 'aria-label': 'Speed read' },
      h(
        'header',
        {},
        h(
          'div',
          { class: 'row' },
          h('div', { class: 'title' }, source.title),
          h('div', { class: 'push' }),
          quiet('card', 'Focus mode', () => switchTo('focus', settings, lines[at].start, source)),
          location.protocol !== 'chrome-extension:' && quiet('page', 'Read on the page', () => switchTo('page', settings, lines[at].start)),
          quiet('close', 'Close', () => close())
        ),
        h('div', { class: 'track' }, h('i', {}, done))
      ),
      words,
      h('footer', {}, h('label', { class: 'check' }, climb, 'Speed up as I go'), h('div', { class: 'controls' }, backButton, startButton, nextButton))
    );
    dialog.dataset.theme = settings.theme;
    dialog.dataset.font = settings.font;
    dialog.dataset.spacing = settings.spacing;
    dialog.style.setProperty('--size', `${settings.size}px`);
    shadow.append(dialog);

    // Puts the red letter exactly on the mark. Words too long for the screen are made smaller.
    function drawWord() {
      [before.textContent, hit.textContent, after.textContent] = aroundFocus(lines[at].words[w]);
      flash.style.transform = 'none';
      const box = flash.getBoundingClientRect();
      const letter = hit.getBoundingClientRect();
      const mark = box.left - lane.getBoundingClientRect().left;
      const middle = letter.left + letter.width / 2 - box.left;
      const fit = Math.min(1, (mark - 12) / middle, (lane.clientWidth - mark - 12) / (box.width - middle));
      flash.style.transformOrigin = `${middle}px 50%`;
      flash.style.transform = `translate(${-middle}px, -50%) scale(${fit})`;
    }

    function drawRest() {
      const read = lines[at].before + (finished ? lines[at].words.length : w);
      const minutes = Math.ceil((total - read) / wpm);
      dialog.classList.toggle('playing', playing);
      done.style.width = `${(read / total) * 100}%`;
      left.textContent = finished ? 'You finished.' : minutes < 2 ? 'About a minute left' : `About ${minutes} minutes left`;
      speed.textContent = `${wpm} wpm`;
      slower.disabled = wpm <= SLOWEST;
      faster.disabled = wpm >= FASTEST;
      startButton.replaceChildren(icon(playing ? 'pause' : 'play'), playing ? 'Pause' : finished ? 'Start over' : 'Start');
      backButton.disabled = at === 0 && w === 0;
      nextButton.disabled = at === lines.length - 1;
      if (playing) return;
      whole.replaceChildren(...lines[at].words.flatMap((word, i) => [h('span', { class: i === w ? 'w on' : 'w' }, word), ' ']));
      whole.scrollTop = whole.children[w].offsetTop - whole.offsetTop - whole.clientHeight / 2; // long sentences: keep your word in view
    }

    function setSpeed(by) {
      wpm = Math.min(FASTEST, Math.max(SLOWEST, wpm + by));
      settings.wpm = wpm;
      climbed = 0;
      store.set('settings', settings);
      drawRest();
    }

    function remember() {
      if (!source.place) return;
      if (at === 0 || finished) delete places[source.place];
      else places[source.place] = { word: lines[at].start, when: Date.now() };
      savePlaces(places);
    }

    function pause() {
      run += 1;
      playing = false;
      drawRest();
    }

    // Starts at the beginning of the sentence, so you never come back halfway through one.
    function start() {
      run += 1;
      const mine = run;
      if (finished) at = 0;
      finished = false;
      playing = true;
      w = 0;
      let due = performance.now() + 500; // a moment to settle your eyes on the first word
      const show = () => {
        drawWord();
        const { words: said } = lines[at];
        const wait = ((60000 / wpm) * holdFor(said[w], w === said.length - 1)) / usual;
        due = Math.max(due, performance.now() - 50) + wait;
        climbed += wait;
        if (settings.climb && climbed >= CLIMB_EVERY && wpm < FASTEST) {
          wpm = Math.min(FASTEST, wpm + 50);
          climbed = 0;
        }
        drawRest();
        setTimeout(step, Math.max(0, due - performance.now()));
      };
      const step = () => {
        if (mine !== run) return;
        if (w + 1 < lines[at].words.length) w += 1;
        else if (at + 1 < lines.length) {
          at += 1;
          w = 0;
          remember();
        } else {
          finished = true;
          remember();
          pause();
          return;
        }
        show();
      };
      show();
    }

    // Back repeats this sentence first, then goes to the one before it.
    function move(by) {
      const repeat = by < 0 && (w > 2 || at === 0);
      at = Math.min(lines.length - 1, Math.max(0, at + (repeat ? 0 : by)));
      w = 0;
      finished = false;
      remember();
      if (playing) start();
      else {
        drawWord();
        drawRest();
      }
    }

    dialog.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === ' ' && e.target.closest?.('button, input')) return;
      const action = {
        ' ': () => (playing ? pause() : start()),
        ArrowLeft: () => move(-1),
        ArrowRight: () => move(1),
        ArrowUp: () => setSpeed(50),
        ArrowDown: () => setSpeed(-50),
        Escape: () => close(),
      }[e.key];
      if (!action) return;
      e.preventDefault();
      action();
    });
    for (const type of ['keyup', 'keypress']) dialog.addEventListener(type, (e) => e.stopPropagation());
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      close();
    });
    dialog.addEventListener('close', () => close());
    // After a mouse click, give the keyboard back to the page so Space means start or pause.
    dialog.addEventListener('click', (e) => { if (e.detail > 0) words.focus({ preventScroll: true }); });

    const oldOverflow = document.documentElement.style.overflow;
    const onHide = () => { if (document.hidden && playing) pause(); };
    const onResize = () => drawWord();

    function close() {
      if (!app) return;
      app = null;
      run += 1;
      document.removeEventListener('visibilitychange', onHide);
      removeEventListener('resize', onResize);
      removeEventListener('pagehide', close);
      document.documentElement.style.overflow = oldOverflow;
      if (dialog.open) dialog.close();
      host.remove();
    }

    app = { close };
    document.documentElement.append(host);
    document.documentElement.style.overflow = 'hidden';
    document.addEventListener('visibilitychange', onHide);
    addEventListener('resize', onResize);
    addEventListener('pagehide', close);
    const word = startWord ?? places[source.place]?.word;
    if (word) at = Math.max(0, lines.findLastIndex((line) => line.start <= word));
    dialog.showModal();
    words.focus({ preventScroll: true });
    drawWord();
    drawRest();
  }

  // ---------- Opening, closing and changing modes ----------

  // Pass `source` to keep reading the same text, such as text you pasted or highlighted.
  async function switchTo(mode, settings, word, source = readPage({ useSelection: false })) {
    settings.mode = mode;
    store.set('settings', settings);
    app?.close();
    await { focus: open, page: openOnPage, speed: openSpeedRead }[mode](source, word);
  }

  let opening = false;
  async function toggle() {
    if (app) {
      app.close();
      return;
    }
    if (opening) return;
    opening = true;
    try {
      const mode = (await store.get('settings'))?.mode;
      if (mode === 'page') await openOnPage(readPage({ useSelection: false }));
      else await (mode === 'speed' ? openSpeedRead : open)(readPage());
    } finally {
      opening = false;
    }
  }

  async function openText(text) {
    const mode = (await store.get('settings'))?.mode;
    await (mode === 'speed' ? openSpeedRead : open)(readText(text));
  }

  globalThis.__focusReader = { toggle, openText };
  if (location.protocol !== 'chrome-extension:') toggle();
})();
