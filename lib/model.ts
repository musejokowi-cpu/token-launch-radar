// Peer-Multiple Radar: one sealed snapshot of the protocol universe in, one ranked board out.
//
// The idea in one paragraph. A pre-token protocol has no market price, but its already-tokenised
// peers do: for every category the snapshot itself tells us what the market pays for a dollar of
// TVL, as the median market-cap-to-TVL ratio of the tokenised protocols in that category. The
// implied value of a pre-token protocol is its TVL priced at that peer multiple, adjusted for
// the two other things the snapshot records: how fast its TVL moved over the last seven days,
// and how long it has already run with no token. Every input comes from the snapshot's own ten
// fields; no protocol name is ever special-cased, and the same functions score every row.
//
// The board ranks pre-token protocols only. Protocols whose token already trades are set aside
// as the live reference set (they are the peers the multiples come from), and products that are
// a wrapped, staked or bridged form of an already-traded token are excluded from the board for
// the same reason the house watchlist excludes them: their launch already happened elsewhere.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  mcap_usd: number | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's version label: the dashboard names it and the board carries it. */
export const MODEL_VERSION = 'peer-multiple-1';

/** Momentum: the seven-day TVL change is clamped to this band before it moves the value. */
export const GROWTH_FLOOR = -50;
export const GROWTH_CAP = 100;
/** Momentum weight: a clamped +100% week lifts the value by this fraction at most. */
export const GROWTH_WEIGHT = 0.35;
/** Maturity: the factor runs from MATURITY_FLOOR at listing to 1.0 at MATURITY_DAYS of age. */
export const MATURITY_FLOOR = 0.55;
export const MATURITY_DAYS = 1460;
/** Age assumed when the snapshot records no listing day: half the maturity window. */
export const UNKNOWN_AGE_DAYS = 540;
/**
 * The shrinkage prior, in phantom peers: every category median is pulled toward the global
 * median in log space with this weight, so a thin category priced off one extreme peer (a
 * prediction market whose single traded peer sits at 400x TVL) cannot set a fantasy price.
 */
export const PRIOR_PEERS = 2;

/** A protocol records no token when both token fields are null (the snapshot's own test). */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/** Categories that are a wrapped, staked or bridged product of a token that already trades. */
const PRODUCT_CATEGORIES = new Set([
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
  'CEX',
]);

/** Names that begin with one of these are an exchange's own product, not a future launch. */
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** True when the protocol is a rankable future launch rather than a product of a traded token. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (/\b(wrapped|staked|staking|restaked|restaking)\b/i.test(p.name)) return false;
  if (/\s(v2|2\.0)$/i.test(p.name) || /\sV2$/.test(p.name)) return false;
  for (const prefix of EXCHANGE_PREFIXES) {
    if (p.name === prefix || p.name.startsWith(`${prefix} `)) return false;
  }
  return true;
}

/** Whole days from the listing day to the snapshot's as-of day, or null when unrecorded. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const from = Date.parse(`${listedAt}T00:00:00Z`);
  const to = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.max(0, Math.round((to - from) / 86_400_000));
}

/** The median of a non-empty list of numbers, taken on a sorted copy so runs are identical. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** What the market pays for one TVL dollar in a category, and how many peers priced it. */
export interface PeerMultiple {
  multiple: number;
  peers: number;
}

/**
 * The peer multiples, read off the snapshot's tokenised protocols. Each category prices at the
 * median of its peers' market-cap-to-TVL ratios, shrunk toward the global median in log space
 * with a prior weight of PRIOR_PEERS phantom peers: a category with many peers keeps nearly
 * its own price, while a category priced off one or two peers is pulled most of the way to
 * the market-wide price, because one extreme ratio is an anecdote, not a market.
 */
export function peerMultiples(snapshot: Snapshot): { byCategory: Map<string, PeerMultiple>; global: PeerMultiple } {
  const ratiosByCategory = new Map<string, number[]>();
  const allRatios: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    allRatios.push(ratio);
    const key = p.category ?? 'Uncategorised';
    const list = ratiosByCategory.get(key);
    if (list === undefined) ratiosByCategory.set(key, [ratio]);
    else list.push(ratio);
  }
  const globalMultiple = allRatios.length === 0 ? 0.25 : median(allRatios);
  const logGlobal = Math.log(globalMultiple);
  const byCategory = new Map<string, PeerMultiple>();
  for (const [category, ratios] of ratiosByCategory) {
    const own = median(ratios);
    const peers = ratios.length;
    const multiple = Math.exp((peers * Math.log(own) + PRIOR_PEERS * logGlobal) / (peers + PRIOR_PEERS));
    byCategory.set(category, { multiple, peers });
  }
  return { byCategory, global: { multiple: globalMultiple, peers: allRatios.length } };
}

/** The full scoring of one protocol: every factor the dashboard shows in its detail view. */
export interface Score {
  implied: number;
  multiple: number;
  peers: number;
  momentum: number;
  maturity: number;
  age: number | null;
}

/** Round a factor to 4 decimals: the board and the dashboard share these exact numbers. */
function round4(n: number): number {
  return Math.round(n * 10_000) / 10_000;
}

/**
 * Score one pre-token protocol from the snapshot's figures and the peer multiples. The three
 * factors are rounded to 4 decimals before they are multiplied, so the dashboard can recompute
 * a row's implied value from the very numbers it prints and land on the board's figure exactly.
 */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  peers: { byCategory: Map<string, PeerMultiple>; global: PeerMultiple },
): Score {
  const peer = peers.byCategory.get(p.category ?? 'Uncategorised') ?? peers.global;
  const growth = Math.min(GROWTH_CAP, Math.max(GROWTH_FLOOR, p.change_7d ?? 0));
  const age = ageDays(asOf, p.listed_at);
  const effectiveAge = age ?? UNKNOWN_AGE_DAYS;
  const multiple = round4(peer.multiple);
  const momentum = round4(1 + (growth / 100) * GROWTH_WEIGHT);
  const maturity = round4(MATURITY_FLOOR + (Math.min(Math.max(effectiveAge, 0), MATURITY_DAYS) / MATURITY_DAYS) * (1 - MATURITY_FLOOR));
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * momentum * maturity));
  return { implied, multiple, peers: peer.peers, momentum, maturity, age };
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the gate's fields, nothing else required, extras allowed. */
export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  [key: string]: unknown;
}

/** The board row as the dashboard carries it: the row plus every input of its score. */
export interface RadarRow extends BoardRow {
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  peer_multiple: number;
  peer_count: number;
  momentum: number;
  maturity: number;
  watchlist: boolean;
}

/** A tokenised protocol in the live reference set: the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  symbol: string | null;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
}

/** Everything the dashboard renders, written by main.ts as data.js beside the page. */
export interface RadarData {
  model_version: string;
  as_of: string;
  source: string;
  floor_usd: number;
  watchlist_size: number;
  board_size: number;
  global_multiple: number;
  global_peers: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Read and lightly validate the sealed snapshot document. */
export function parseSnapshot(text: string): Snapshot {
  const doc = JSON.parse(text) as Snapshot;
  if (!Array.isArray(doc.protocols) || !Array.isArray(doc.watchlist)) {
    throw new Error('snapshot: protocols and watchlist must be arrays');
  }
  return doc;
}

/** The protocol's main chain for planning: the first chain the snapshot lists. */
function mainChain(p: SnapshotProtocol): string {
  return p.chains.length === 0 ? 'Ethereum' : p.chains[0]!;
}

/** Farming capital for a protocol, tiered by the TVL a farmer would be joining. */
function capitalFor(tvl: number): number {
  if (tvl >= 500_000_000) return 2500;
  if (tvl >= 100_000_000) return 1500;
  if (tvl >= 25_000_000) return 750;
  return 300;
}

/** A rough all-in gas and fee budget for one session, by the class of the main chain. */
function sessionCost(chain: string): string {
  if (chain === 'Ethereum') return '$15-40 in mainnet gas';
  if (['Arbitrum', 'Base', 'Optimism', 'zkSync Era', 'Linea', 'Scroll', 'Mantle', 'Blast', 'Mode', 'Zora'].includes(chain)) {
    return '$1-5 in L2 gas';
  }
  return '$2-10 in gas and fees';
}

/** The core weekly action for a category: what a farmer actually does inside the protocol. */
function coreAction(category: string | null, name: string): string {
  switch (category) {
    case 'Lending':
    case 'Uncollateralized Lending':
      return `supply the capital as collateral in ${name} and run a conservative borrow-and-resupply loop at under 60% of the borrow limit`;
    case 'Dexes':
    case 'Derivatives':
      return `trade spot or perps through ${name} every week and keep a small two-sided liquidity position in its busiest pool`;
    case 'Yield':
    case 'Yield Aggregator':
    case 'Farm':
    case 'Leveraged Farming':
      return `deposit the capital into ${name}'s highest-TVL vault or farm and compound the yield back in weekly`;
    case 'Launchpad':
      return `register for ${name}'s sale whitelist, complete its tasks, and take a small allocation in each launch it runs`;
    case 'Payments':
      return `route real payments through ${name} weekly (payroll or supplier runs count) so the wallet builds a genuine usage history`;
    case 'Options':
    case 'Options Vault':
      return `deposit into ${name}'s flagship option vault and roll the position each epoch instead of letting it sit idle`;
    case 'RWA':
    case 'RWA Lending':
      return `onboard, complete ${name}'s KYC once, and hold a position in its flagship real-world-asset pool`;
    case 'Risk Curators':
      return `allocate the capital across ${name}'s curated vaults, weighted to the largest vault, and rebalance monthly`;
    case 'Gaming':
    case 'NFT Marketplace':
      return `play or trade inside ${name} weekly with the capital as working inventory, finishing its seasonal quests`;
    default:
      return `use ${name}'s core product every week with the capital: deposit, transact, and keep the position open between sessions`;
  }
}

/** How many weeks of history to build, by how long the protocol has already run. */
function weeksFor(age: number | null): number {
  if (age === null) return 10;
  if (age >= 730) return 8;
  if (age >= 365) return 10;
  return 12;
}

/**
 * The farm plan for one protocol: five concrete steps, each carrying its cost and its time.
 * Every figure in a step comes from the protocol's own snapshot row (its chains, its TVL tier,
 * its age) and the category's action, so two protocols never share a plan word for word unless
 * the snapshot itself makes them twins.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = mainChain(p);
  const capital = capitalFor(p.tvl_usd);
  const gas = sessionCost(chain);
  const weeks = weeksFor(age);
  const chainNote = p.chains.length > 1 ? ` It also runs on ${p.chains[1]}; split the capital 70/30 across both chains from week 3.` : '';
  return [
    {
      text: `Set up one fresh wallet for ${p.name} and fund it with $${capital.toLocaleString('en-US')} of working capital on ${chain}, the chain where most of its TVL sits. Keep the wallet dedicated: one wallet per protocol keeps any future snapshot claim clean.`,
      cost: `${gas} to fund and approve`,
      time: 'about 30 minutes, once',
    },
    {
      text: `Start the core position: ${coreAction(p.category, p.name)}. Size it at the full funded capital from day one; dust positions rarely qualify for anything.${chainNote}`,
      cost: `${gas} per session, plus any protocol fee shown before you sign`,
      time: '20-40 minutes for the first session',
    },
    {
      text: `Build a track record: repeat the core action every week for ${weeks} weeks without withdrawing the principal. Vary amounts and days slightly so the history reads as real usage, and log every transaction hash in a spreadsheet.`,
      cost: `${gas} per weekly session, roughly $${(capital * 0.01 * weeks).toFixed(0)} all-in over the plan`,
      time: `${weeks} weeks, 15-30 minutes a week`,
    },
    {
      text: `Cover the second surface: if ${p.name} runs a points, quests or governance program, join it and vote in at least two proposals; if it does not, add a second product surface (a second pool, market or vault) so the wallet is not a one-transaction farmer.`,
      cost: 'usually free beyond gas already budgeted',
      time: '1 hour to set up, then minutes a week',
    },
    {
      text: `Stay claim-ready: watch ${p.name}'s official announcement channels weekly, keep the wallet funded with a small gas reserve, and never move the position in the week of a snapshot rumour. If a token launches, claim only from the official link and expect a claim window measured in weeks, not days.`,
      cost: 'a $20-50 gas reserve kept untouched',
      time: '10 minutes a week until launch, indefinite',
    },
  ];
}

/** A farm step as board.json carries it: the action with its cost and time in one string. */
export function stepText(step: FarmStep): string {
  return `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
}

/** Build the ranked board: every rankable pre-token protocol, scored and sorted by value. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const peers = peerMultiples(snapshot);
  const scored: { p: SnapshotProtocol; score: Score }[] = [];
  for (const p of snapshot.protocols) {
    if (!isRankable(p)) continue;
    scored.push({ p, score: impliedValue(p, snapshot.as_of, peers) });
  }
  scored.sort((a, b) => b.score.implied - a.score.implied || (a.p.slug < b.p.slug ? -1 : 1));
  return scored.map(({ p, score }, i) => ({
    slug: p.slug,
    name: p.name,
    rank: i + 1,
    implied_value_usd: score.implied,
    farm_steps: farmSteps(p, score.age).map(stepText),
  }));
}

/** The live reference set: the tokenised protocols with the largest market caps. */
export function liveRows(snapshot: Snapshot, limit = 30): LiveRow[] {
  const live: LiveRow[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0) continue;
    live.push({
      slug: p.slug,
      name: p.name,
      symbol: p.symbol,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      multiple: p.tvl_usd > 0 ? Math.round((p.mcap_usd / p.tvl_usd) * 1000) / 1000 : 0,
    });
  }
  live.sort((a, b) => b.mcap_usd - a.mcap_usd || (a.slug < b.slug ? -1 : 1));
  return live.slice(0, limit);
}

/** Build the board and the dashboard's data together, from one scoring pass. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const peers = peerMultiples(snapshot);
  const watchlist = new Set(snapshot.watchlist);
  const scored: { p: SnapshotProtocol; score: Score }[] = [];
  for (const p of snapshot.protocols) {
    if (!isRankable(p)) continue;
    scored.push({ p, score: impliedValue(p, snapshot.as_of, peers) });
  }
  scored.sort((a, b) => b.score.implied - a.score.implied || (a.p.slug < b.p.slug ? -1 : 1));
  const rows: RadarRow[] = scored.map(({ p, score }, i) => ({
    slug: p.slug,
    name: p.name,
    rank: i + 1,
    implied_value_usd: score.implied,
    farm_steps: farmSteps(p, score.age).map(stepText),
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    age_days: score.age,
    peer_multiple: score.multiple,
    peer_count: score.peers,
    momentum: score.momentum,
    maturity: score.maturity,
    watchlist: watchlist.has(p.slug),
  }));
  const board: BoardRow[] = rows.map((r) => ({
    slug: r.slug,
    name: r.name,
    rank: r.rank,
    implied_value_usd: r.implied_value_usd,
    farm_steps: r.farm_steps,
  }));
  const radar: RadarData = {
    model_version: MODEL_VERSION,
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    watchlist_size: snapshot.watchlist.length,
    board_size: rows.length,
    global_multiple: Math.round(peers.global.multiple * 1000) / 1000,
    global_peers: peers.global.peers,
    rows,
    live: liveRows(snapshot),
  };
  return { board, radar };
}

/** The dashboard's data file: the radar as one script the page reads with no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR = ${JSON.stringify(radar)};\n`;
}

/**
 * The gate's shape, checked before anything is written: 100 to 4,000 rows, ranks exactly
 * 1 to N, values never rising as rank ascends, every watchlist slug present, and every
 * farm step 20 to 600 characters once trimmed. Returns the first problem, or null.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100 to 4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let previous = Number.POSITIVE_INFINITY;
  for (let i = 0; i < board.length; i++) {
    const row = board[i]!;
    if (!slugs.has(row.slug)) return `row ${i + 1}: slug ${row.slug} is not in the snapshot`;
    if (seen.has(row.slug)) return `row ${i + 1}: slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (row.rank !== i + 1) return `row ${i + 1}: rank is ${row.rank}, expected ${i + 1}`;
    if (!(row.implied_value_usd >= 1)) return `row ${i + 1}: implied value is not positive`;
    if (row.implied_value_usd > previous) return `row ${i + 1}: implied value rises as rank ascends`;
    previous = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${i + 1}: ${row.farm_steps.length} farm steps, outside 3 to 12`;
    for (const step of row.farm_steps) {
      const trimmed = step.trim();
      if (trimmed.length < 20 || trimmed.length > 600) return `row ${i + 1}: a farm step is ${trimmed.length} characters, outside 20 to 600`;
    }
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  }
  return null;
}
