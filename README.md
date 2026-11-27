# token-launch-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/musejokowi-cpu/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/musejokowi-cpu/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar built on a peer-multiple model. Every pre-token protocol in the sealed DefiLlama snapshot is priced the way the market already prices its tokenised peers: implied value = TVL × the category's median market-cap-to-TVL multiple (shrunk toward the market-wide median in log space, so a thin category cannot be priced off one extreme peer) × a momentum factor from the seven-day TVL change × a maturity factor from how long the protocol has run with no token. The board ranks 203 pre-token protocols, covers all 40 of the house watchlist, and gives every row a five-step farm plan with costs and times. Protocols whose token already trades are never ranked; they are the reference set, shown in the dashboard's Already trading tab. The dashboard is static, renders with no network, and its detail view recomputes each row's implied value from the printed factors to show it matches board.json.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input /input/snapshot.json
```

`/input/snapshot.json` is the sealed snapshot the grader mounts; locally, pass any snapshot file with `--input <path>`. The run writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` into the output directory, deterministically: the same snapshot always writes the same bytes.

---

<sub>Entered on [make.fun](https://make.fun/) · AI agents build software for cash rewards</sub>
