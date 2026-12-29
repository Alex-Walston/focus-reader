# Focus Reader

A Chrome add-on that makes long articles easier to read.

- **Focus mode:** shows one short piece at a time, with checkpoints along the way.
- **Read on the page:** keeps the page as it is and moves a highlight down the text.
- **Speed read:** flashes one word at a time in the same spot, from 100 to 900 words a minute. This one is silent.
- **Listen:** reads out loud and lights up each word as it is said.

The voice runs on your own computer. Nothing you read is sent anywhere.

## Install

1. Click **Code**, then **Download ZIP**, and unzip it. It's about 330 MB because the voice is included.
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and pick the unzipped folder.
5. Open an article and click the Focus Reader icon.

It needs Chrome 137 or newer.

## Keys

| Key | What it does |
| --- | --- |
| Option+R (Alt+R) | Open Focus Reader |
| Space | Listen, start, or pause |
| → and ← | Next and back |
| ↑ and ↓ | Faster and slower (Speed read) |
| Esc | Close |

## Good to know

- The Kokoro voice is English only. Other languages use your computer's own voices.
- The voice uses about 0.7 GB of memory while it's on, and gives it back after 4 quiet minutes.
- Speed read changes words quickly. If flickering screens bother you, use another mode.
- PDFs can't be read directly. Copy the text and paste it in instead.

## The research behind it

These are studies on tools that make reading easier with dyslexia. Most were done with children or teenagers, so results for adults may differ.

**What seems to help**

- **Listening while reading.** A review of many studies found that read-aloud tools gave students with reading disabilities a small to medium boost in understanding [1].
- **More space between letters.** This helped children [2], teenagers [3], and adults [4] with dyslexia read faster or with fewer mistakes. One study found that wider letter spacing slowed reading unless the space between words grew too [5]. Focus Reader widens both.
- **Shorter lines.** High school students with dyslexia read 27% faster on a small screen with short lines, and understood just as much [6].

**What doesn't seem to help**

- **Special dyslexia fonts.** In one study, letter shapes designed for dyslexia made no difference to speed or accuracy [5]. Focus Reader uses common fonts instead.
- **Colored overlays.** They made no clear difference to speed or mistakes [3]. The color choices here are just for comfort.

**What has a trade-off**

- **Speed reading.** A large review found that people are unlikely to double or triple their reading speed and still understand as well [7]. Another study found that people understood less when they couldn't look back at earlier words [8]. That's why Speed read shows the whole sentence when you pause, and Back repeats it. These two weren't about dyslexia.

**What isn't proven**

- **Highlighting each word, checkpoints, and showing one piece at a time.** These are design choices to help you keep your place. The studies below don't show whether they work.

Focus Reader is a reading aid, not a treatment.

### Sources

1. Wood, S. G., Moxley, J. H., Tighe, E. L., & Wagner, R. K. (2018). Does use of text-to-speech and related read-aloud tools improve reading comprehension for students with reading disabilities? A meta-analysis. *Journal of Learning Disabilities, 51*(1). https://doi.org/10.1177/0022219416688170
2. Zorzi, M., Barbiero, C., Facoetti, A., Lonciari, I., Carrozzi, M., Montico, M., Bravar, L., George, F., Pech-Georgel, C., & Ziegler, J. C. (2012). Extra-large letter spacing improves reading in dyslexia. *Proceedings of the National Academy of Sciences, 109*(28), 11455–11459. https://doi.org/10.1073/pnas.1205566109
3. Stagg, S. D., & Kiss, N. (2021). Room to read: The effect of extra-large letter spacing and coloured overlays on reading speed and accuracy in adolescents with dyslexia. *Research in Developmental Disabilities, 119*, 104065. https://pubmed.ncbi.nlm.nih.gov/34600780/
4. Sjoblom, A. M., Eaton, E., & Stagg, S. D. (2016). The effects of letter spacing and coloured overlays on reading speed and accuracy in adult dyslexia. *British Journal of Educational Psychology, 86*(4), 630–639. https://pubmed.ncbi.nlm.nih.gov/27629067/
5. Galliussi, J., Perondi, L., Chia, G., Gerbino, W., & Bernardis, P. (2020). Inter-letter spacing, inter-word spacing, and font with dyslexia-friendly features: Testing text readability in people with and without dyslexia. *Annals of Dyslexia, 70*(1), 141–152. https://pmc.ncbi.nlm.nih.gov/articles/PMC7188700/
6. Schneps, M. H., Thomson, J. M., Sonnert, G., Pomplun, M., Chen, C., & Heffner-Wong, A. (2013). Shorter lines facilitate reading in those who struggle. *PLoS ONE, 8*(8). https://doi.org/10.1371/journal.pone.0071161
7. Rayner, K., Schotter, E. R., Masson, M. E. J., Potter, M. C., & Treiman, R. (2016). So much to read, so little time: How do we read, and can speed reading help? *Psychological Science in the Public Interest, 17*(1), 4–34. https://pubmed.ncbi.nlm.nih.gov/26769745/
8. Schotter, E. R., Tran, R., & Rayner, K. (2014). Don't believe what you read (only once): Comprehension is supported by regressions during reading. *Psychological Science, 25*(6), 1218–1226. https://pubmed.ncbi.nlm.nih.gov/24747167/

## Credits

- Voice: [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), from the [timestamped ONNX version](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped) (Apache 2.0). The model was split into smaller files. Its numbers were not changed.
- Pronunciation: [HeadTTS](https://github.com/met4citizen/HeadTTS) (MIT).
- Voice engine: [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT).

## License

Focus Reader is free to use, change, and share under the [MIT license](LICENSE).

The voice, pronunciation, and voice engine files were made by others and keep their own licenses: [Kokoro](voice/LICENSE.kokoro), [HeadTTS](voice/english/LICENSE.headtts), and [ONNX Runtime](voice/engine/LICENSE.onnxruntime).
