# Focus Reader

A Chrome add-on that makes long articles easier to read.

- **Focus mode:** shows one short piece at a time, with checkpoints along the way.
- **Read on the page:** keeps the page as it is and moves a highlight down the text.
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
| Space | Listen or pause |
| → and ← | Next and back |
| Esc | Close |

## Good to know

- The Kokoro voice is English only. Other languages use your computer's own voices.
- The voice uses about 0.7 GB of memory while it's on, and gives it back after 4 quiet minutes.
- PDFs can't be read directly. Copy the text and paste it in instead.

## The research behind it

These are studies on tools that make reading easier with dyslexia. Most were done with children or teenagers, so results for adults may differ.

**What seems to help**

- **Listening while reading.** A review of many studies found that read-aloud tools gave a small to medium boost in understanding [1]. A later study found the same for children with dyslexia [2].
- **More space between letters.** This helped children [3], teenagers [4], and adults [5] with dyslexia read faster or with fewer mistakes. One study found that wider letter spacing slowed reading unless the space between words grew too [6]. Focus Reader widens both.
- **Shorter lines.** High school students with dyslexia read 27% faster on a small screen with short lines, and understood just as much [7].

**What doesn't seem to help**

- **Special dyslexia fonts.** Children didn't read any faster or more accurately with the Dyslexie font than with Arial [8]. Focus Reader uses common fonts instead.
- **Colored overlays.** They made no clear difference to speed or mistakes [4]. The color choices here are just for comfort.

**What isn't settled**

- **Highlighting words as they're read.** Read-aloud helped with or without highlighting, and highlighting added no clear extra benefit [2]. It's here to help you keep your place.
- **Checkpoints and showing one piece at a time.** These are design choices. None of the studies below tested them.

Focus Reader is a reading aid, not a treatment. For improving reading skill itself in children and teenagers, a review of 22 trials found that phonics teaching was the only approach with confirmed results [9].

### Sources

1. Wood, S. G., Moxley, J. H., Tighe, E. L., & Wagner, R. K. (2018). Does use of text-to-speech and related read-aloud tools improve reading comprehension for students with reading disabilities? A meta-analysis. *Journal of Learning Disabilities, 51*(1). https://doi.org/10.1177/0022219416688170
2. Keelor, J. L., Creaghead, N. A., Silbert, N. H., Breit, A. D., & Horowitz-Kraus, T. (2023). Impact of text-to-speech features on the reading comprehension of children with reading and language difficulties. *Annals of Dyslexia, 73*(3), 469–486. https://doi.org/10.1007/s11881-023-00281-9
3. Zorzi, M., Barbiero, C., Facoetti, A., Lonciari, I., Carrozzi, M., Montico, M., Bravar, L., George, F., Pech-Georgel, C., & Ziegler, J. C. (2012). Extra-large letter spacing improves reading in dyslexia. *Proceedings of the National Academy of Sciences, 109*(28). https://doi.org/10.1073/pnas.1205566109
4. Stagg, S. D., & Kiss, N. (2021). Room to read: The effect of extra-large letter spacing and coloured overlays on reading speed and accuracy in adolescents with dyslexia. *Research in Developmental Disabilities, 119*. https://doi.org/10.1016/j.ridd.2021.104065
5. Sjoblom, A. M., Eaton, E., & Stagg, S. D. (2016). The effects of letter spacing and coloured overlays on reading speed and accuracy in adult dyslexia. *British Journal of Educational Psychology, 86*(4). https://doi.org/10.1111/bjep.12127
6. Galliussi, J., Perondi, L., Chia, G., Gerbino, W., & Bernardis, P. (2020). Inter-letter spacing, inter-word spacing, and font with dyslexia-friendly features: Testing text readability in people with and without dyslexia. *Annals of Dyslexia, 70*(1). https://doi.org/10.1007/s11881-020-00194-x
7. Schneps, M. H., Thomson, J. M., Sonnert, G., Pomplun, M., Chen, C., & Heffner-Wong, A. (2013). Shorter lines facilitate reading in those who struggle. *PLoS ONE, 8*(8). https://doi.org/10.1371/journal.pone.0071161
8. Kuster, S. M., van Weerdenburg, M., Gompel, M., & Bosman, A. M. T. (2018). Dyslexie font does not benefit reading in children with or without dyslexia. *Annals of Dyslexia, 68*(1), 25–42. https://doi.org/10.1007/s11881-017-0154-6
9. Galuschka, K., Ise, E., Krick, K., & Schulte-Körne, G. (2014). Effectiveness of treatment approaches for children and adolescents with reading disabilities: A meta-analysis of randomized controlled trials. *PLoS ONE, 9*(2), e89900. https://doi.org/10.1371/journal.pone.0089900

## Credits

- Voice: [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), from the [timestamped ONNX version](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped) (Apache 2.0). The model was split into smaller files. Its numbers were not changed.
- Pronunciation: [HeadTTS](https://github.com/met4citizen/HeadTTS) (MIT).
- Voice engine: [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT).
