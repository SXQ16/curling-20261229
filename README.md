# curling-20261229

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/SXQ16/curling-20261229/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/SXQ16/curling-20261229/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

**Yuanyang Hotpot Curling （鸳鸯火锅冰壶）** — an original curling game where the
sheet is a top-down yuanyang hotpot: spicy red-oil broth on the left, clear
broth on the right, and the house is the taiji at the pot's heart. You skip the
Meatballs against the Fishballs over 4 ends, 8 stones a side, with aim, curl,
weight, chopstick sweeping that paints an oil trail, takeouts, guards, the
free-guard zone, the hog line, hammer and proper end scoring.

It runs offline in a desktop browser from static files: no network requests,
no libraries, synthesized WebAudio sound (M mutes), keyboard and mouse play,
live score, end counter, hammer marker and stones-remaining pips.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Hand the entry in (copies `game/` and `screenshots/` to `/output` and writes
`/output/dossier.json` with the vendored make.fun library):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## How to play

Mouse (or ←/→) aims, Q/E picks the curl, hold SPACE (or mouse) to charge the
weight and release to throw. While your meatball slides, hold SPACE to sweep
with the chopsticks: sweeping cuts the broth drag and straightens the curl,
so it carries farther. Draw to the taiji button, guard it, or take the
fishballs out — but before the fifth stone of an end, guards in the free-guard
zone cannot be removed, and a stone that never crosses the hog line is hogged.
Closest stone to the button scores the end; the loser takes the hammer. R
restarts with a fresh pot, M mutes. 红油滚烫，落壶无悔。
