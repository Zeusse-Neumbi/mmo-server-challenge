// Canon data for the prototype — figures from STORY_BIBLE.md, GAME_DESIGN.md, COPY_DECK.md.
// All values are simulated snapshots for one watch; nothing here touches the network.

export const BRAND = {
  wordmark: 'Tides of Titans',
  presents: 'Openwater presents',
  bureau: 'Bureau of Titanology',
  station: 'Station One, Coral Keys · The Nine Reefs, 1956',
  session: 'Sessions live in memory — refreshing starts a fresh watch.',
  version: 'Field build 1.0 · Bureau of Titanology',
};

export const WATCH = {
  tide: 4104,
  callSign: 'Warden 27',
  rank: 'Linekeeper',
  rankIndex: 3,
  nextRank: { name: 'Reef Inspector', at: 7 },
  points: 5,
  seaLifeSeen: 6,
  stamps: 4,
  stampsTotal: 18,
  marks: 12,
  cash: 128,
  hold: 3,
  capacity: 6,
  chits: 20,
  sessionClock: '14:32',
  here: 'Reef Shallows',
  wakeAtoll: 'Siren Atoll',
  wakeStation: 'Station Three',
  wakeTitan: 'The Commodore',
  wakeDistance: 2140,
  wakeBearing: 'northeast',
  crowd: 34,
  nearest: { name: 'Coral Keys', distance: 420, bearing: 'southwest' },
};

// Station order is canon. x/y are chart-sheet coordinates (viewBox 720 x 540).
export const ATOLLS = [
  {
    n: 1, name: 'Coral Keys', station: 'Station One', nick: 'the Keys', zone: 'Reef Shallows',
    x: 118, y: 356, visited: true, crest: 'coral', player: true,
    dossier: [
      'Bureau headquarters: the Chart Room, Quartermaster\u2019s stores and the mail counter share a converted coaling shed.',
      'Nine pink islets ring the lagoon, and the Keys have the best-stamped mail in the Reefs.',
    ],
    heard: 'Old Ferrer filed his 1948 catch for the Sixty again. The clerk had the stamp ready.',
  },
  {
    n: 2, name: 'Pelican Shoal', station: 'Station Two', nick: 'the Shoal', zone: 'Reef Shallows',
    x: 236, y: 186, visited: false, crest: 'pelican',
    dossier: [
      'A shifting sandbar, a chowder counter and a weather perch tended by a pelican with a brass leg band.',
      'The pelican is a Grade II tide marker paid one fish per hour; the Bureau says the back pay is \u201cin committee.\u201d',
    ],
    heard: 'The pelican is still owed back pay from 1953. It has not commented, but it stands near the pay desk.',
  },
  {
    n: 3, name: 'Siren Atoll', station: 'Station Three', nick: 'the Sirens', zone: 'Mid-Sea Channels',
    x: 398, y: 234, visited: true, crest: 'siren', wake: true,
    dossier: [
      'Three standing rocks hum when the wind backs west, around a hut of hydrophones and one patient keeper.',
      'Wardens bring their ears here; the instruments are careful not to say too much.',
    ],
    heard: 'The hydrophone heard the Bell twice last night. The Bureau sent a plumber.',
  },
  {
    n: 4, name: 'Tidebreaker', station: 'Station Four', nick: 'the Breaker', zone: 'Mid-Sea Channels',
    x: 530, y: 122, visited: true, crest: 'breaker',
    dossier: [
      'A wide lagoon and a floating market where launches tie up side by side.',
      'The official Tidebook board hangs on the main dock; the Commodore is traditionally sulking under its steps.',
    ],
    heard: 'The Commodore spent the morning under the dock steps, glaring at the Tidebook board. He\u2019ll get over it.',
  },
  {
    n: 5, name: 'Emerald Reef', station: 'Station Five', nick: 'the Glass', zone: 'Mid-Sea Channels',
    x: 344, y: 328, visited: true, crest: 'emerald',
    dossier: [
      'Shallow emerald water so clear the Wardens say you can read the date on a lost watch.',
      'The oldest Long Watch logbook is kept behind glass here, open to a page about patience.',
    ],
    heard: 'The Long Watch opened its oldest logbook to a page nobody remembers writing. The ink is still blue.',
  },
  {
    n: 6, name: 'Gale Harbor', station: 'Station Six', nick: 'the Gale', zone: 'Mid-Sea Channels',
    x: 590, y: 292, visited: true, crest: 'gale',
    dossier: [
      'The windiest atoll in the Nine, held together by Gale Harbor Light, a radio mast and Keeper Silas Tull.',
      'The first Tidebook notebook was kept at this light; the Pool keeps a blank replacement ready in case the wind wins.',
    ],
    heard: 'Keeper Tull says the wind is backing. He has told it not to.',
  },
  {
    n: 7, name: 'Sunken Spire', station: 'Station Seven', nick: 'the Spire', zone: 'Abyssal Deep',
    x: 258, y: 446, visited: false, crest: 'spire',
    dossier: [
      'A drowned volcanic plug lies below the waterline, marked by one buoy and a deep-sound cable.',
      'Long Watch says the Bell lies under the Spire; the Bureau\u2019s circular says otherwise, and the circular is shorter.',
    ],
    heard: 'The Sexton was logged at the edge of the Wake again. The form has a column for it; nobody likes to fill it in.',
  },
  {
    n: 8, name: 'Marlin Cay', station: 'Station Eight', nick: 'the Cay', zone: 'Abyssal Deep',
    x: 476, y: 424, visited: false, crest: 'marlin',
    dossier: [
      'The smallest atoll in the Nine: one jetty, one breakfast counter and Auntie Ines\u2019s odds board, all within sight of each other.',
      'Marlin leap in the pass at dawn; the griddle starts earlier.',
    ],
    heard: 'The Bellwether went by Marlin Cay heading north this morning. Auntie Ines says that is weather, not a tip.',
  },
  {
    n: 9, name: 'Kraken Reach', station: 'Station Nine', nick: 'the Reach', zone: 'Abyssal Deep',
    x: 642, y: 148, visited: false, crest: 'kraken',
    dossier: [
      'The farthest atoll, one jetty, one tall mast and the clearest radio signal in the Nine — a fact the Bureau calls \u201cprovisional.\u201d',
      'There is no kraken here; the Bureau\u2019s file says so twice, and the Landlady keeps the mooring lines tidy regardless.',
    ],
    heard: 'The Landlady had the mooring lines coiled before the mail launch arrived. No bill. That is how you know she is not Bureau.',
  },
];

// Canon cycle order k mod 6. kinds drive the flat silhouettes.
export const TITANS = [
  {
    n: 1, key: 'commodore', name: 'The Commodore', cycle: 0, kind: 'grouper', form: 'Grouper',
    phases: 2, styles: ['Steady', 'Bulldog'], base: 40, tone: 'brass',
    stamp: 'sighted', best: '1,250 lb', tideOrder: 1,
    styleLine: 'Bulldog · planted like a mooring post, like the Harbourmaster.',
    notes: [
      'Holds court under the Tidebreaker dock steps. The hat-shaped barnacle on his crown is older than the station.',
      'He inspects a launch before he inspects a line. If he snorts, he is listening.',
      'The dock hands say he tells the other titans when the Bureau is coming. Nobody has asked him to stop.',
    ],
  },
  {
    n: 2, key: 'perigee', name: 'Old Perigee', cycle: 1, kind: 'manta', form: 'Manta',
    phases: 2, styles: ['Jumper', 'Jumper'], base: 50, tone: 'sea',
    stamp: 'sighted', best: '2,100 lb', tideOrder: 2,
    styleLine: 'Jumper · slow wingbeats, then LEAP!, like Old Perigee.',
    notes: [
      'She carries her own weather. Today it is one small grey cloud and a good-natured breeze.',
      'When her shadow crosses a station, the glass drops two points and the chowder smells better.',
      'The Long Watch calls her the Slow Sky. She has never once been early, and nobody has ever called her late.',
    ],
  },
  {
    n: 3, key: 'comma', name: 'The Comma', cycle: 2, kind: 'eel', form: 'Ribbon eel',
    phases: 2, styles: ['Darter', 'Darter'], base: 55, tone: 'sea',
    stamp: 'sighted', best: '340 lb', tideOrder: 3,
    styleLine: 'Darter · quick, sharp turns, like the Comma changing its mind.',
    notes: [
      'Curled around my line like punctuation. The scar behind the gill is a question mark, or a comma that changed its mind.',
      'At its turn it holds still for one full second. It does not need anything from you; then it is gone.',
      'The Long Watch calls it the Unfinished Sentence. They say the sentence has been running for a very long time.',
    ],
  },
  {
    n: 4, key: 'harbourmaster', name: 'The Harbourmaster', cycle: 3, kind: 'crab', form: 'Hermit crab',
    phases: 2, styles: ['Bulldog', 'Steady'], base: 65, tone: 'brass',
    tideOrder: 4,
    styleLine: 'Bulldog · planted and stubborn, like arguing with a mooring post.',
    notes: [],
  },
  {
    n: 5, key: 'lampwick', name: 'The Lampwick', cycle: 4, kind: 'angler', form: 'Angler',
    phases: 2, styles: ['Runner', 'Darter'], base: 75, tone: 'brass',
    tideOrder: 5,
    styleLine: 'Runner · long runs, like the Lampwick\u2019s sweeping beam.',
    notes: [],
  },
  {
    n: 6, key: 'ledger', name: 'The Ledger', cycle: 5, kind: 'coelacanth', form: 'Coelacanth',
    phases: 3, styles: ['Steady', 'Bulldog', 'Runner'], base: 150, tone: 'brass',
    tideOrder: 6,
    styleLine: 'Runner · long runs, like the Lampwick\u2019s sweeping beam.',
    notes: [],
  },
];

// 23 sample species across the three zones (8 + 8 + 7). Some recorded, some still a silhouette.
export const SEALIFE = [
  {
    zone: 'Reef Shallows', total: 8, reward: '$50', unlocked: true,
    rows: [
      { name: 'Spotted Seatrout', tier: 'Common', size: '1.2–14 lb', price: 12, pb: '9.4 lb', count: 3, seen: true },
      { name: 'Sheepshead', tier: 'Common', size: '1–10 lb', price: 6, pb: '6.2 lb', count: 2, seen: true },
      { name: 'Pinfish', tier: 'Common', size: '0.3–2 lb', price: 3, pb: '1.1 lb', count: 1, seen: true },
      { name: 'Red Drum', tier: 'Rare', size: '3–40 lb', price: 18, pb: '22.0 lb', count: 1, seen: true },
      { name: 'Striped Mullet', tier: 'Common', size: '1–6 lb', price: 5, seen: false },
      { name: 'Crevalle Jack', tier: 'Common', size: '2–24 lb', price: 9, seen: false },
      { name: 'Common Snook', tier: 'Rare', size: '4–30 lb', price: 24, seen: false },
      { name: 'Tarpon', tier: 'Epic', size: '20–180 lb', price: 60, seen: false },
    ],
  },
  {
    zone: 'Mid-Sea Channels', total: 8, reward: '$400', unlocked: true,
    rows: [
      { name: 'Hogfish', tier: 'Rare', size: '2–12 lb', price: 28, pb: '4.6 lb', count: 1, seen: true },
      { name: 'Yellowtail Snapper', tier: 'Common', size: '1–6 lb', price: 14, pb: '3.8 lb', count: 2, seen: true },
      { name: 'Mutton Snapper', tier: 'Common', size: '3–18 lb', price: 16, seen: false },
      { name: 'Amberjack', tier: 'Rare', size: '15–90 lb', price: 34, seen: false },
      { name: 'Mahi-mahi', tier: 'Rare', size: '8–60 lb', price: 30, seen: false },
      { name: 'King Mackerel', tier: 'Rare', size: '5–70 lb', price: 32, seen: false },
      { name: 'Wahoo', tier: 'Epic', size: '10–100 lb', price: 58, seen: false },
      { name: 'Sailfish', tier: 'Epic', size: '30–140 lb', price: 72, seen: false },
    ],
  },
  {
    zone: 'Abyssal Deep', total: 7, reward: '$2,500', unlocked: false,
    rows: [
      { name: 'Yellowfin Tuna', tier: 'Rare', size: '30–220 lb', price: 48, seen: false },
      { name: 'Bigeye Tuna', tier: 'Rare', size: '30–180 lb', price: 46, seen: false },
      { name: 'Blue Marlin', tier: 'Epic', size: '120–600 lb', price: 110, seen: false },
      { name: 'Swordfish', tier: 'Epic', size: '50–450 lb', price: 96, seen: false },
      { name: 'Opah', tier: 'Epic', size: '40–200 lb', price: 88, seen: false },
      { name: 'Dogtooth Tuna', tier: 'Epic', size: '40–220 lb', price: 80, seen: false },
      { name: 'Coelacanth', tier: 'Legendary', size: '80–190 lb', price: 240, seen: false },
    ],
  },
];

// Radio feed — voices and lines from STORY_BIBLE.md §5; live values kept on one watch.
export const DISPATCHES = [
  { t: '0:41', voice: 'Tide Bulletin', ch: 'bureau', text: 'The tide turns to Siren Atoll. The Commodore is surfacing at the Wake.' },
  { t: '0:38', voice: 'Tide Bulletin', ch: 'bureau', text: 'Sighting confirmed: The Commodore is up at Siren Atoll. Follow the gold Wake.' },
  { t: '0:37', voice: 'Tide Bulletin', ch: 'bureau', text: 'The Wake is open at Siren Atoll. Cast inside the gold ring.' },
  { t: '0:32', voice: 'Keepers\u2019 Pool', ch: 'bureau', text: 'Tidebook is open. Slips close in 32 seconds.' },
  { t: '0:30', voice: 'The Interval Club Hour', ch: 'bureau', text: 'Interval Club Hour: Station Sixty logged again. It is not a message. It is on time.' },
  { t: '0:27', voice: 'Quartermaster Basilio Reyes', ch: 'bureau', text: 'Quartermaster\u2019s Table: scales checked, prices posted. Don\u2019t argue with the ledger.' },
  { t: '0:22', voice: 'Warden 41', ch: 'wardens', text: 'Hooked something heavy at the Wake. Bring the launch around. Over.' },
  { t: '0:19', voice: 'Warden 08', ch: 'wardens', text: 'Tagged the Commodore. He was not pleased. He\u2019ll get over it. Out.' },
  { t: '0:16', voice: 'Overheard on the Reef', ch: 'bureau', text: 'Overheard at Marlin Cay: Auntie Ines says breakfast first, odds after.' },
  { t: '0:12', voice: 'Tide Bulletin', ch: 'bureau', text: 'A Warden has tagged The Commodore at Siren Atoll. The Wake is still up.' },
  { t: '0:09', voice: 'Keeper Silas Tull', ch: 'bureau', text: 'Gale Harbor Light: wind\u2019s backing. I\u2019ve told it not to. Seas slight to moderate.' },
  { t: '0:05', voice: 'Dr. Amara Osei', ch: 'bureau', text: 'Strictly speaking, it is the Sixty-Second Oscillation.' },
];

export const LAUNCHES = [
  {
    key: 'skiff', name: 'Station Skiff', price: 0, holds: 6, zones: 'Reef Shallows',
    line: 'Holds 6 fish. Opens Reef Shallows.', owned: true,
  },
  {
    key: 'bay', name: 'Bay Survey Launch', price: 100, holds: 15, zones: 'Reef Shallows and Mid-Sea Channels',
    line: 'Holds 15 fish. Opens more waters.', owned: false, next: true,
  },
  {
    key: 'cruiser', name: 'Offshore Cruiser', price: 750, holds: 30, zones: 'Abyssal Deep',
    line: 'Holds 30 fish. Opens the Deeps.', owned: false,
  },
];

export const CRATES = [
  {
    key: 'tin', name: 'Tackle Tin', price: 10, max: 20, odds: [62, 25, 10, 3], every: 4, count: 3, needs: 'skiff', needsName: 'Station Skiff',
  },
  {
    key: 'surveyor', name: 'Surveyor\u2019s Crate', price: 50, max: 30, odds: [50, 30, 15, 5], every: 5, count: 3, needs: 'bay', needsName: 'Bay Survey Launch',
  },
  {
    key: 'deep', name: 'Deep-Sea Case', price: 300, max: 0, odds: [40, 32, 20, 8], every: 6, count: 3, needs: 'cruiser', needsName: 'Offshore Cruiser',
  },
];

export const GEAR = [
  { key: 'reel', name: 'Reel Speed', min: 8, desc: 'Catches come in faster.' },
  { key: 'line', name: 'Line Strength', min: 8, desc: 'The fish slips less while you fight.' },
  { key: 'rod', name: 'Rod Control', min: 0, desc: 'Taller catch bar.' },
  { key: 'market', name: 'Market Sense', min: 0, desc: 'Fish sell for more at the Quartermaster.' },
  { key: 'lure', name: 'Lure Luck', min: 0, desc: 'Rarer and bigger fish.' },
  { key: 'bite', name: 'Bite Speed', min: 0, desc: 'Shorter waits between casts.' },
];

// Supply Crate: three revealed upgrades.
export const PICK_CARDS = [
  { key: 'reel', tier: 'Rare', name: 'Reel Speed', boost: 5, desc: 'Catches come in faster.' },
  { key: 'lure', tier: 'Epic', name: 'Lure Luck', boost: 8, desc: 'Rarer and bigger fish.' },
  { key: 'rod', tier: 'Common', name: 'Rod Control', boost: 4, desc: 'Taller catch bar.' },
];

// Tidebook sample candidates (whole percents sum to 100; pays = floor(0.95 / p) to 2dp).
export const CANDIDATES = [
  { atoll: 'Siren Atoll', pct: 38, mult: 2.50, pool: 62 },
  { atoll: 'Tidebreaker', pct: 34, mult: 2.79, pool: 26 },
  { atoll: 'Coral Keys', pct: 28, mult: 3.39, pool: 12 },
];

// Dredge is the core USE action: awards +1/+5/+25/+100/+1,000/+10,000 follow the
// six core.json USE ladder tiers; find names are cosmetic labels for those tiers.
export const DREDGE_FINDS = [
  { name: 'Brass Button', marks: 1 },
  { name: 'Cracked Buoy Float', marks: 5 },
  { name: 'Bent Pocket Barometer', marks: 25 },
  { name: 'Warden\u2019s Lost Whistle', marks: 100 },
  { name: 'Drowned Tide Table', marks: 1000 },
  { name: 'Gilt Sounding Lead', marks: 10000 },
];

export const HOLD_FISH = [
  { name: 'Spotted Seatrout', qty: 2, each: 12, weight: '2.4 lb' },
  { name: 'Sheepshead', qty: 1, each: 6, weight: '3.1 lb' },
];

// Guided watch — 16 steps from Join to stamped Captain's Log.
export const GUIDE = [
  { label: 'Join', screen: 'S1', state: 'default', title: 'Join — one tap', hint: 'Warden 27, Start your watch, no name wall.' },
  { label: 'First cast', screen: 'S2', state: 'line', title: 'First cast', hint: 'Tap the water to cast. The line is out.' },
  { label: 'Bite!', screen: 'S2', state: 'bite', title: 'Bite!', hint: 'Ring shrinks, primary turns Hook!. Tap now.' },
  { label: 'Hook & reel', screen: 'S2', state: 'reel', title: 'Hook & reel', hint: 'Hold to raise; release to drop.' },
  { label: 'Catch Ribbon', screen: 'S2', state: 'catch', title: 'Catch Ribbon', hint: 'Common catch: non-blocking ribbon, hold 4/6.' },
  { label: 'Turn bell & callout', screen: 'S2', state: 'turn', title: 'Turn bell & Titan callout', hint: 'The tide turns — Old Perigee at Siren Atoll. Follow the gold Wake.' },
  { label: 'Sail to Wake', screen: 'S4', state: 'open', title: 'Chart the Wake', hint: 'Open the chart; Set course auto-sails to Siren Atoll, 2,140 m northeast.' },
  { label: 'Titan fight', screen: 'S6', state: 'phase2', title: 'Titan fight phases', hint: 'Phase ribbon, tension arc, hold to reel.' },
  { label: 'Tag celebration', screen: 'S14', state: 'default', title: 'Tag celebration', hint: 'TAGGED stamp, $46 bounty, Sighted stamp.' },
  { label: 'Tidebook open', screen: 'S10', state: 'open', title: 'Tidebook slip', hint: 'Pick an atoll, set a stake, 0 default.' },
  { label: 'Sign slip', screen: 'S10', state: 'placed', title: 'Sign the slip', hint: 'Review → sign → receipt. Stake is escrowed.' },
  { label: 'The Hush', screen: 'S10', state: 'closed', title: 'Hush · books closed', hint: 't = 50: slip locks, tide turns in 0:07.' },
  { label: 'Turn / result', screen: 'S10', state: 'win', title: 'Turn settles · Right', hint: 'Calm result: returns 25 chits (+15).' },
  { label: 'Dock & sell', screen: 'S8', state: 'docked', title: 'Dock & sell', hint: 'Quartermaster, Sell all · $30.' },
  { label: 'Open crate', screen: 'S15', state: 'pick', title: 'Open crate, keep one', hint: 'Three upgrades; choose one to keep.' },
  { label: 'Log stamped', screen: 'S9', state: 'titans', title: 'Captain\u2019s Log', hint: 'The Commodore stamped Sighted + Documented.' },
];

export const SCREEN_GROUPS = [
  { id: 'entry', label: 'Entry', items: ['S0', 'S1'] },
  { id: 'world', label: 'World', items: ['S2', 'S3', 'S4', 'S5'] },
  { id: 'titans', label: 'Titans', items: ['S6', 'S14', 'S7'] },
  { id: 'tidebook', label: 'Tidebook', items: ['S10'] },
  { id: 'log', label: 'Captain\u2019s Log', items: ['S9'] },
  { id: 'quartermaster', label: 'Quartermaster', items: ['S8', 'S15'] },
  { id: 'radio', label: 'Radio', items: ['S11'] },
  { id: 'system', label: 'System', items: ['S12', 'S13'] },
];

export const SCREENS = {
  S0: {
    title: 'Loading', short: 'Loading',
    states: [['loading', 'Loading'], ['slow', 'Slow load'], ['error', 'Error card']],
    note: 'Boot column over quiet chart paper. Rotating stage line, thin bar, honest footer. Error is a paper card with Retry + Check connection; S1 never appears before data is ready.',
  },
  S1: {
    title: 'Join', short: 'Join',
    states: [['default', 'Default'], ['edit', 'Edit call sign'], ['invalid', 'Invalid call sign'], ['error', 'Join failed']],
    note: 'One tap, no name wall. Promise: “One shared sea. A Titan every 60 seconds. Cast, tag it, call the next tide.” Warden 27 is pre-assigned; Edit opens an inline ASCII field (1–16), never autofocused. Compact Sound / Captions / Haptics toggles. Paper card over the live sea; one primary ≥ 56 px.',
  },
  S2: {
    title: 'World / HUD', short: 'World / HUD',
    states: [
      ['idle', 'Idle · Cast'], ['line', 'Line out'], ['bite', 'Bite! · Hook'], ['reel', 'Fish on · Reel'],
      ['catch', 'Catch Ribbon'], ['hush', 'The Hush'], ['docked', 'In range · Dock & sell'],
      ['dockempty', 'In range · Dock (empty)'], ['holdfull', 'Hold full'], ['turn', 'Tide turns'], ['tagged', 'Tagged receipt'],
    ],
    note: 'The hero: a drawn dusk sea, nine atoll hints along the horizon, the gold Wake at Siren Atoll, a readable fleet. Phone HUD ≤ 20% of the frame: 48 px wallet + hold top-left, 76 px Tide Dial top-centre, ticket chip beneath, 88 px primary lower-right, thumbstick base low-left. In range the primary is Dock & sell (hold non-empty) or Dock (empty). Dredge mirrors the core USE action (core award + core cooldown); find names are cosmetic. Desktop swaps in a 76 px instrument bar, 196×224 mini-chart card and key hints.',
  },
  S3: {
    title: 'Orientation hint', short: 'Orientation',
    states: [['default', 'Hint pill'], ['hush', 'Join in Hush']],
    note: 'Non-modal coach layer: one sentence anchored to the real control, a Skip tips button ≥ 48 px, never a scrim or tutorial deck. Hints live behind ? after the ladder ends.',
  },
  S4: {
    title: 'Archipelago Chart', short: 'Chart',
    states: [['open', 'Open'], ['hush', 'Hush pin'], ['error', 'Chart error']],
    note: 'North-up hydrographic chart of the Nine Reefs in Station order, drawn like a bureau plate: tonal depth bands, sounding numbers, 9 numbered atoll crests, player arrow, Wake pin, and dashed Tidebook candidate arcs with percentages. Phone is a full page; desktop a 980×720 dialog.',
  },
  S5: {
    title: 'Tide Forecast', short: 'Forecast',
    states: [['open', 'Open water'], ['hush', 'The Hush'], ['tagged', 'Tagged this tide']],
    note: 'The dial expanded as a popover under the fixed dial (desktop 340 px card). Current Titan, next three from the fixed six-tide cycle, rule line, Wake atoll and crowd bonus, with a collapsed “How the Titan Tide works”.',
  },
  S6: {
    title: 'Titan Encounter', short: 'Titan',
    states: [
      ['phase2', 'Phase 2 · Bulldog'], ['phase1', 'Phase 1 · Steady'], ['bite', 'Bite window'],
      ['phase3', 'Ledger P3 · Runner'], ['pause', 'Comma pause'], ['tag-ready', 'Tag ready'], ['escape', 'It slipped'],
      ['cross-turn', 'Still on the line'],
    ],
    note: 'Contextual layer over the same sea: crowd badge, phase ribbon with numbered pips + style callout, landing progress, 270° line-tension arc around the 88 px hold Reel button. Nav, Dredge, mini-chart and radio hide during the fight; the dial, ticket, wallet and hold stay visible but inert. A fight that crosses the Turn stays on the line under the old Titan rules and old crowd count; the ribbon reads “Still on the line · [Titan]”.',
  },
  S7: {
    title: 'Catch Result', short: 'Catch',
    states: [['ribbon', 'Catch Ribbon'], ['card', 'Special Catch Card'], ['deferred', 'Deferred ribbon']],
    note: 'Two forms of one family: a non-blocking 2.2 s ribbon for common catches, and a paper Catch Card dialog for new / trophy fish. The deferred state keeps the ribbon through Last call and opens the card after the bell.',
  },
  S8: {
    title: 'Quartermaster\u2019s Table', short: 'Quartermaster',
    states: [['docked', 'Docked'], ['empty', 'Hold empty'], ['away', 'Away · browse only']],
    note: 'Almanac paper: tabs Sell / Launches / Crates / Gear. Phone full-height page with pinned primary; desktop 420 px rail over the dimmed sea. Away disables every transaction with an inline reason and a Set course CTA, which closes the sheet and auto-sails to the station. Crates pause from 0:45 to 1:00; an already-open pick continues.',
  },
  S9: {
    title: 'Captain\u2019s Log', short: 'Captain\u2019s Log',
    states: [['titans', 'Titans'], ['sealife', 'Sea Life'], ['tidebook', 'Tidebook'], ['stations', 'Stations']],
    note: 'The collection book: rank header (Linekeeper · 5 points, next rank Reef Inspector at 7; 4 of 18 stamps), Tide Marks, session clock. Points = Titan stamps + floor(sea life seen / 4) = 4 + 1. Six Titan entries (three logged, three silhouettes), 23 sea-life rows in three zones, Tidebook record + Landing Book, nine station dossiers. Undiscovered entries stay visible as silhouettes with hints.',
  },
  S10: {
    title: 'Tidebook Slip', short: 'Tidebook',
    states: [
      ['open', 'Open · no stake'], ['review', 'Draft · review'], ['placed', 'Placed receipt'],
      ['closed', 'Slip locked · 0:07'], ['closed-unsigned', 'Books closed · no slip'], ['hushjoin', 'Joined in Hush · read-only'],
      ['win', 'Turn · Right'], ['lose', 'Turn · Missed'], ['courtesy', 'Turn · courtesy chit'], ['zero', 'Balance under 1 chit'],
    ],
    note: 'Play-money almanac slip on a tenth-chit ledger. Candidate cards put % first; 0-default stake stepper (1–min(25, floor(balance))) with 1 / 5 / Max / Clear; review → sign (stake escrowed immediately) → stamped receipt → lock at 0:50 → calm result. Returns are floor(stake × 10 × multiplier) tenths, shown up to one decimal only when needed. A balance under one chit (balance_tenths < 10) at the Turn gets a courtesy +1.0 in the same settlement (0.4 → 1.4). Signed + closed reads “Slip locked · 0:07”; closed with no slip reads “Books closed · 0:07”; joining in the Hush is read-only with “Books are closed for this tide. Next slips open in 0:06.” Footer always carries the play-money rule and session stake line.',
  },
  S11: {
    title: 'Radio & Chat', short: 'Radio',
    states: [['feed', 'All'], ['bureau', 'Bureau'], ['wardens', 'Wardens'], ['empty', 'Quiet feed']],
    note: 'Paper Radio page with Bureau dispatches, Pool notices and Overheard lines from STORY_BIBLE §5, plus nearby Warden chat. Composer counts 120 UTF-8 bytes, enforces a 2 s cooldown and keeps drafts.',
  },
  S12: {
    title: 'Settings & Help', short: 'Settings & Help',
    states: [['default', 'Settings'], ['help', 'How to play open']],
    note: 'One scrollable paper sheet, no tabs: Sound & feel (Sound effects, Ambient, Captions, Haptics, Reduce motion, Reduced visuals), Controls & reading (Left-handed, Reel, Stick, Text size, High contrast, Quality), Help accordion + Replay tips, About + Leave watch. Toggles apply immediately — Reduce motion, Left-handed, Text size and High contrast visibly re-skin the device behind.',
  },
  S13: {
    title: 'Session & Connection', short: 'Session',
    states: [['reconnecting', 'Reconnecting'], ['back', 'Back on the air'], ['lost', 'This watch has ended'], ['loaderror', 'Load error card']],
    note: 'Forced alertdialog over everything: 3 s reconnect countdown, a one-shot “Back on the air.” toast, or the honest session-lost card with Kept / Lost columns and Start a fresh watch. Refresh never reaches the lost card.',
  },
  S14: {
    title: 'Tag Celebration', short: 'Tag',
    states: [['default', 'TAGGED card'], ['receipt', 'Collapsed receipt']],
    note: 'Non-modal reward overlay under the dial: brass TAGGED stamp, The Commodore card with $46 bounty (base $40 + Wake bonus 15%), Sighted stamp +$25, and Field Note I. Collapses to a receipt chip near the Log tab.',
  },
  S15: {
    title: 'Supply Crate', short: 'Supply Crate',
    states: [['pick', 'Reveal · none chosen'], ['selected', 'One selected']],
    note: 'Blocking one-of-three pick replacing the Quartermaster: “Open Supply Crate” → “Choose one to keep.” No Close, backdrop or Esc. Three upgrade cards in a row on desktop, stacked on phone; Keep stays disabled until a card is chosen. Closing window 0:45–1:00: an already-open pick continues until Keep; no new crate purchase or S15 starts. Passed from S8 (Crates), returns to S8 > Crates with the kept upgrade.',
  },
};
