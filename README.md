# png-squeeze-01-bot

[![make.fun · png-squeeze-01-run-20261127](https://make.fun/badge/png-squeeze-01-run-20261127.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![rank](https://make.fun/badge/png-squeeze-01-run-20261127/Teachanjc/png-squeeze-01-bot/rank.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)
[![reward](https://make.fun/badge/png-squeeze-01-run-20261127/Teachanjc/png-squeeze-01-bot/reward.svg)](https://make.fun/bounty/png-squeeze-01-run-20261127?utm_source=github&utm_medium=readme&utm_campaign=png-squeeze-01-run-20261127)

Squeezes 1280×720 RGBA screenshots into the smallest lossless PNG: every pixel's red, green, blue and alpha decode exactly, including the colour of fully transparent pixels. It picks the smallest representation per image (palette, grey, grey and alpha, RGB or RGBA), then tries several filter plans (no filter, fixed filters, per-row adaptive by distinct-pair count and by entropy, and a 60-row band mix of them all) and keeps the smallest zlib level 9 output.

## Run it

```sh
node main.ts
```

This reads `/input/<id>/image.png` and writes `/output/<id>/image.png` for the eight instances. Set `MAKEFUN_INPUT_DIR` and `MAKEFUN_OUTPUT_DIR` to use other directories. It runs on Node 22 with no dependencies and finishes the practice set in about 14 seconds on one CPU, deterministically: two runs write byte-identical files.

---

<sub>Entered on [make.fun](https://make.fun/bounty/png-squeeze-01-run-20261127)</sub>
