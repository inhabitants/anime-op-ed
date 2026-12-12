# Anime OP/ED Bank

**English** · [Português](README.pt-BR.md) · [Live](https://www.sapiensinteticos.com/anime)

158 anime openings and endings, measured frame by frame and read as grammar. Every
piece carries its numbers (how many shots, how long they last, how fast the camera
moves against the subject, how much of the frame is dark), a thesis in one sentence,
five rules you can direct with, and a closed set of labels: school, base technique,
palette rule, technical break, connecting thread, motion engine and what it would
cost to make with AI.

[![Openings cut, endings breathe: the bank's front page](media/card.jpg)](https://www.sapiensinteticos.com/anime)

It is a library of references, not a dataset of frames. No video is stored or
shipped here: the page plays the official uploads through YouTube's embed, and the
bank keeps only what was measured and what was read.

## What the bank found

| | Openings (80) | Endings (78) |
|---|---|---|
| Shots per piece (median) | 32 | 8 |
| Median shot length | 1.6 s | 6.6 s |
| Subject motion | 5.8 % of frame/s | 2.4 % of frame/s |
| Dark frame share | 39.5 % | 37.9 % |
| Most common school | psychological (17), shonen action (16) | melancholic (24) |
| What AI can make of it today | 60 % need heavy action | 46 % are stills, 47 % calm takes |

An opening is a march: world, cast and conflict, cut on the beat. An ending is one
device held for a minute and a half. Same darkness, same running time, a quarter of
the cuts.

## Use it for your own work

The point is to learn the grammar and then make something that is yours.

- **Directing a music video or a short.** Filter by school or cost, open three pieces,
  and copy the rules, not the drawings: "three gears of cutting, contemplative verse
  over 3 s, micro-cuts before the chorus, 1 to 1.5 s shots in the chorus" works with
  any character.
- **Video and music LoRAs.** Use the measurements as the brief and the evaluation,
  never as training data. The rhythm, cut density and darkness of a school become
  numbers your own outputs can be checked against, while the weights learn only from
  material you made or have the rights to.
- **Measuring your own cut.** `decupagem/decupa.py` runs on any file or link and gives
  you the same sheet, so you can put your edit next to the bank and see where it
  differs.

## Run it

The page is static. Anything that serves files will do:

```bash
git clone https://github.com/inhabitants/anime-op-ed
cd anime-op-ed
npx serve site
```

The bank itself is Node 20+ with no dependencies:

```bash
node banco/anime.mjs eixos              # the closed taxonomy with counts
node banco/anime.mjs busca --escola melancolica --tipo ed
node banco/anime.mjs ficha OP-001       # one full sheet
node banco/anime.mjs compara            # openings vs endings
node banco/anime.mjs lacunas            # schools and techniques nobody covered yet
node --test banco/nucleo.test.mjs
```

## Add a piece

```bash
node banco/anime.mjs adiciona --tipo op --obra "Title" --seq OP1 --ano 2024 --estudio "Studio" --url https://www.youtube.com/watch?v=...
node banco/ingere.mjs --id OP-081       # measure + read + rebuild
node banco/publica.mjs                  # regenerate site/data.json
```

`ingere.mjs` downloads the video to a local `acervo/` folder (ignored by git, point it
elsewhere with `BANCO_ANIME_ACERVO`), measures it with the local engine and asks Gemini
for the reading through `banco/leitor.mjs`.

- **Measuring** is local and free: Python 3.10+, `pip install -r requirements.txt`,
  plus `ffmpeg` and `yt-dlp` on the path. No model is involved, so the numbers do not
  hallucinate.
- **Reading** needs `GEMINI_API_KEY` ([get one](https://aistudio.google.com/apikey)).
  The default model is `gemini-3.5-flash-lite`, the cheapest one that watches video;
  change it with `GEMINI_MODEL`. The prompts are in `banco/prompts/`, and every label
  is validated against the taxonomy in `banco/nucleo.mjs`.

## Files

- `site/`: the page (`index.html`, `app.js`, `styles.css`) and the `data.json` it reads.
- `banco/fontes.json`: the 160 sources: title, sequence, year, studio, IMDb rating, link.
- `banco/medidas/`: what the engine measured, one JSON per piece.
- `banco/leituras/`: thesis, five rules and labels, one JSON per piece.
- `banco/pecas.jsonl` and `banco/CATALOGO.md`: the compiled bank, rebuilt by `anime.mjs constroi`.
- `banco/nucleo.mjs`: the taxonomy and the validation. The vocabulary lives here.
- `decupagem/`: the measurement engine. Cuts, shot length, global vs residual optical
  flow, darkness, sharpness, audio onsets and beat, contact sheets.

The code and the labels speak Portuguese; the READMEs speak both.

## Contributing

Pull requests are welcome, especially new pieces (the `lacunas` command lists the
schools and techniques with no coverage), better readings of an existing piece, and
new measurements in the engine. Fork it and build your own bank for music videos,
commercials or film trailers: the engine does not care what it measures.

## License

Code under MIT. Measurements, readings, taxonomy and text under CC BY 4.0. The anime
themselves belong to their studios and rights holders; this repository links to their
official uploads and holds none of their footage. See [LICENSE](LICENSE).

Made at [Sapiens Sintéticos](https://www.sapiensinteticos.com/anime).
