# STORY BIBLE — Openwater: Tides of Titans

**Status:** v0.1 narrative draft (9-reef canon), Dec 2026.

> **Canon status:** the canonical implemented slice is
> [`playable/`](playable/README.md), which uses the **16-site 4×4 “Sixteen
> Reefs”** roster in `playable/data/atolls.json` (the original nine station
> dossiers here are preserved; seven new stations were added in the playable
> data). Voice, tone and character canon in this file remain the reference;
> gameplay/numbers are owned by `playable/` and the playable-updated
> [`GAME_DESIGN.md`](GAME_DESIGN.md). Server wiring:
> [`WIRING_PLAN.md`](WIRING_PLAN.md).

**One line:** Every sixty seconds the sea keeps its appointment; a Titan rises at the Wake, and the Nine Reefs turn to see who called.

## 1. Quick canon sheet (lift exactly)

| Item | Canon |
|---|---|
| Title & wordmark | `Openwater: Tides of Titans` (title); brand line `OPENWATER PRESENTS` over the in-game wordmark `TIDES OF TITANS`. Never "Open Water" or "Tides of the Titans." |
| World | **The Nine Reefs** ("the Reefs"), in-world 1956. Address: The Bureau of Titanology, Station One, Coral Keys, the Nine Reefs. No continent, capital or outside authority. |
| Core myth | **The Bell Under the Reefs**: a drowned bell tolls once every 60 seconds; where its note breaks the surface is **the Wake**; titans rise to see who called. The Bureau denies it as the **Sixty-Second Oscillation**. Never explain it; never let it gate a rule. |
| Bureau | **Bureau of Titanology**, est. 1947 (nine years old in 1956). Offices: Office of the Registrar · Tidal Survey Section · Chart Room · Quartermaster's Table · Stations One–Nine. Voice: "the Bureau," never "I." |
| Other bodies | **Long Watch** (retired keepers; old names; insists the Bell is a bell) · **Interval Club** (Station Sixty listeners; radio show **The Interval Club Hour**) · **Harbour Leagues** (atoll market boards) · **Quiet Tide Society** (keeps the minute; no slips). |
| Recurring people | Deputy Registrar **Odile Vane** · Keeper **Silas Tull** (Gale Harbor Light) · **Auntie Ines** (Marlin Cay) · Quartermaster **Basilio Reyes** · Dr. **Amara Osei** (Tidal Survey) · **Old Ferrer** (Warden Emeritus) · **the pelican** ("tide marker, Grade II," never speaks). |
| Tidebook & Pool | **Tidebook** = public prediction almanac and slip, run by the **Keepers' Pool**. **Chits** are Tidebook-only play money with no cash value; never bought, sold, transferred or exchanged for `$`. |
| Wardens | You are a **Tide Warden**; form of address **Warden**. Call signs like **Warden 27**: auto-assigned, optional inline edit once at join (ASCII `[A-Za-z0-9 _.-]`, 1–16 characters; empty submit shows "Call sign can't be empty. Use Warden 27 or type one."). Never "player" or "Captain" in-world. |
| Watch framing | One sitting = a **watch**. No accounts; in-memory only. Refresh or close ends the watch and loses its wallet, stamps, rank and chits. Only your call sign, preferences and orientation hints persist locally. |
| Atolls, in Station order | Coral Keys (Station One) · Pelican Shoal (Station Two) · Siren Atoll (Station Three) · Tidebreaker (Station Four) · Emerald Reef (Station Five) · Gale Harbor (Station Six) · Sunken Spire (Station Seven) · Marlin Cay (Station Eight) · Kraken Reach (Station Nine). |
| Titan cycle (`k mod 6`) | 0 The Commodore · 1 Old Perigee · 2 The Comma · 3 The Harbourmaster · 4 The Lampwick · 5 The Ledger. Only these six are hookable. |
| Styles & phases | Commodore steady→bulldog · Old Perigee jumper→jumper · Comma darter→darter (one-second pause at phase change) · Harbourmaster bulldog→steady · Lampwick runner→darter (phase 2 dims arena visually only) · Ledger steady→bulldog→runner (phase 2 at 55%, phase 3 at 80%). |
| Bounties & stamps | Base bounties **$40 / $50 / $55 / $65 / $75 / $150 (apex, The Ledger)**. Stamps: **Sighted** 1 tag (+$25), **Documented** 3 (+$50), **Certified** 6 (+$100). One tag per Warden per tide. |
| Warden ranks | Points = Titan stamps + floor(sea life seen / 4). Thresholds 0, 1, 2, 4, 7, 10, 14, 18. 0 **Deputy Warden** (0) · 1 **Tide Warden** (1) · 2 **Wake Watcher** (2) · 3 **Linekeeper** (4) · 4 **Reef Inspector** (7) · 5 **Stormreader** (10) · 6 **Titanographer** (14) · 7 **Keeper of the Almanac** (18 points **and** Full Almanac, all 18 Titan stamps). Ranks 0–6 are points only. |
| Launches | **Station Skiff** (owned; hold 6) · **Bay Survey Launch** (`$100`; hold 15; opens more waters) · **Offshore Cruiser** (`$750` proposed, tunable; hold 30; opens the Deeps). They add hold space and water access only: never promise speed. |
| Supply Crates & skills | **Tackle Tin** · **Surveyor's Crate** · **Deep-Sea Case** (gating: Tackle Tin ← Station Skiff, Surveyor's Crate ← Bay Survey Launch, Deep-Sea Case ← Offshore Cruiser). Step: "Choose one to keep." Six gear skills: Reel Speed, Line Strength, Rod Control, Market Sense, Lure Luck, Bite Speed. |
| UI proper nouns | **Tide Dial** · **Titan Tide** · **the Wake** · **the Hush** · **the Turn** · **Captain's Log** (tabs Titans / Sea Life / Tidebook / Stations) · **Quartermaster's Table** (tabs Sell / Launches / Crates / Gear) · **Supply Crate** · **Dredge** · **Tide Marks** · **Tidebook slip** · **ticket chip** · **chits**. |
| Currencies | `$` = cash in the wallet only; **chits** = Tidebook-only play money (20-chit allowance, tenth-chit balance/returns, whole-chit stakes, 1.0 courtesy chit at settlement when balance is below one chit, 95% returned); **Tide Marks** = non-spendable score equal to the core USE balance (Dredge). Never mix or convert. |
| Radio calls | Stations answer as **Station One**…**Station Nine** (atoll names also work). Written "Warden 27," spoken "Warden Two-Seven." "Over" expects a reply; "Out" ends the message; never "over and out." |
| Spelling locks | **The Harbourmaster** and **Harbour Leagues** (with u) · **Gale Harbor** (no u) · **Keepers' Pool** (apostrophe after s) · **Sixty-Second Oscillation** (hyphenated, no "60") · **the Sixty** = unclaimed seasonal stamp · **Station Sixty** = mystery signal. Never interchange the last two. |
| Common spellings | Common nouns follow the DESIGN_SYSTEM spelling standard; proper nouns above never change. Titan and atoll names stay in English in UI; translator notes explain their sense. |

**Rank usage.** Every rank is addressed as "Warden"; rank appears as nameplate chevrons and in the Captain's Log header. All 18 Titan stamps = **Full Almanac**. Rank 7 **Keeper of the Almanac** requires both Full Almanac and the 18-point threshold; ranks 0–6 advance by points alone. "Keeper of the Almanac" is a Warden rank, not a lighthouse keeper or a Pool officer, and is never shortened to "the Keeper."

## 2. World & premise

**The Nine Reefs, 1956.** Nine atolls scattered across one warm, weather-prone sea, with no mainland, capital or outside authority on the charts. The communities are mixed and international — fishers, lighthouse keepers, divers, cooks, clerks — and each atoll has its own name for things. The texture is mid-century field work: paper forms, stamps, brass instruments, valve radios, typewriters and surplus launches held together by string and stubbornness. "Post-war" means tight rations and shoestring budgets, never battle trauma. The sea is not angry; it is keeping office hours.

**The Bell Under the Reefs.** Before the Bureau, before the charts, a great bronze bell went down under the Nine — the Long Watch says beneath the drowned Spire. Once every sixty seconds, the story goes, it tolls once. Where the note breaks the surface is **the Wake**, and titans rise there to see who called. Nobody knows why a minute: keepers say a minute is how long it takes a bell to remember it is a bell. Whether the Bell exists is never settled — not by the Bureau, not by the Long Watch, not by the game. It has no voice, no messenger, no cult, no doomsday and no mechanics beyond the Wake and the tide. A Warden who ignores the myth can press every button and predict every turn correctly.

**The Bureau and how it talks.** The **Bureau of Titanology** (est. 1947, nine years old and still not on speaking terms with the tide) keeps nine stations and wants one complete Titan Census. Officially there is no Bell: the interval is the **Sixty-Second Oscillation**, a transient submarine barometric phenomenon. The circular runs eleven pages; all appendices are missing. Staff are asked, courteously, to check their arithmetic. The Bureau speaks in the passive voice, prefers "the Bureau" to "I," files what it cannot explain, and says: "The Bureau is not in a position to confirm the existence of the Bell." It does not order anyone to lie; it simply has a form for everything else.

**The Pool and the rest of the reef.** The **Keepers' Pool**, a lighthouse-keepers' association, has run the **Tidebook** since a Gale Harbor keeper opened the first notebook in 1947: neighbouring candidates, odds from reef geometry, chits with no cash value. The Bureau calls the Tidebook "not science"; the Pool calls the Bureau "the tenant." The **Long Watch** (retired keepers, older than the Bureau) keeps the old names and insists the Bell is a bell. The **Interval Club** listens for Station Sixty and sends the Bureau a card each year. The **Harbour Leagues** are atoll market boards that compete over the best-kept dock and pass strongly worded motions. The **Quiet Tide Society** keeps the minute by standing still and declines to sign slips. No faction is a villain; the worst thing anyone does is write a letter.

**Why you are a Tide Warden.** The sea turns on a hard one-minute beat, and the old charts cannot say where it will turn next. Every turn brings a Wake somewhere in the Nine and a Titan up to see who called. The Bureau cannot post a clerk on every wave, so it deputises you on the spot: no exam, no fee, call sign assigned, one launch, one rod, one Captain's Log. Sail, cast, tag, log and release; sell fish at the Quartermaster's Table; sign a Tidebook slip only if you want to. The pay is bounties, stamp bonuses and the sea air. The Bureau does not kill titans. We tag titans here; we don't hold wakes.

**Watch framing.** A **watch** is one sitting. There are no accounts: the Bureau keeps your record in memory, so refreshing or closing the page ends the watch and loses its wallet, stamps, rank and chits. Only your call sign, preferences and orientation hints persist locally. The reset belongs to the fiction as well as the build: a Warden's work is proved in the Captain's Log for as long as the watch lasts. Say "Sessions live in memory — refreshing starts a fresh watch," never "your data was lost." Do not promise a continued career, leaderboards or a permanent collection.

## 3. Gazetteer — the Nine Reefs

Always list atolls in Station order. Call signs are **Station One** … **Station Nine**; a station also answers to its atoll name. Station perks in the dossiers are flavour only: they give no rule bonus, and Tidebook odds come from reef geometry, not local custom. Dossier strings use ` / ` to mark the two display lines; each sentence is one line.

### Station One · Coral Keys
- **Call sign / local name:** Station One · "the Keys." **Landmark:** converted coaling-shed headquarters; nine pink islets.
- **Identity / radio flavor:** Bureau HQ in a coaling shed; best-stamped mail in the Reefs; typewriters and gulls on the feed, dockets read like scripture.
- **Dossier (two lines):** "Bureau headquarters: the Chart Room, Quartermaster's stores and the mail counter share a converted coaling shed. / Nine pink islets ring the lagoon, and the Keys have the best-stamped mail in the Reefs."
- **Heard on the reef:** "Old Ferrer filed his 1948 catch for the Sixty again. The clerk had the stamp ready."

### Station Two · Pelican Shoal
- **Call sign / local name:** Station Two · "the Shoal." **Landmark:** shifting sandbar, chowder counter, weather perch.
- **Identity / radio flavor:** best chowder in the Reefs and a pelican on the payroll (brass leg band; "tide marker, Grade II"; one fish per hour; back pay owed since 1953); feed cluttered with spoons and seabirds.
- **Dossier (two lines):** "A shifting sandbar, a chowder counter and a weather perch tended by a pelican with a brass leg band. / The pelican is a Grade II tide marker paid one fish per hour; the Bureau says the back pay is 'in committee.'"
- **Heard on the reef:** "The pelican is still owed back pay from 1953. It has not commented, but it stands near the pay desk."

### Station Three · Siren Atoll
- **Call sign / local name:** Station Three · "the Sirens." **Landmark:** three black humming rocks; hydrophone hut.
- **Identity / radio flavor:** the three rocks hum in a westerly; hydrophone station; where the Bell is most often heard, not seen; feed half-whisper with long pauses and echoes.
- **Dossier (two lines):** "Three standing rocks hum when the wind backs west, around a hut of hydrophones and one patient keeper. / Wardens bring their ears here; the instruments are careful not to say too much."
- **Heard on the reef:** "The hydrophone heard the Bell twice last night. The Bureau sent a plumber."

### Station Four · Tidebreaker
- **Call sign / local name:** Station Four · "the Breaker." **Landmark:** floating market; official Tidebook board on the main dock; dock steps below it.
- **Identity / radio flavor:** floating market in a big lagoon; official Tidebook board; feed is scales, gulls and prices — the announcer is also a fishmonger.
- **Dossier (two lines):** "A wide lagoon and a floating market where launches tie up side by side. / The official Tidebook board hangs on the main dock; the Commodore is traditionally sulking under its steps."
- **Heard on the reef:** "The Commodore spent the morning under the dock steps, glaring at the Tidebook board. He'll get over it."

### Station Five · Emerald Reef
- **Call sign / local name:** Station Five · "the Glass." **Landmark:** glass-clear shallows; Long Watch bookroom.
- **Identity / radio flavor:** shallow green water "so clear you can read the date on a lost watch"; oldest Long Watch logbook kept behind glass; feed clear as water, with a faint page-turning rustle.
- **Dossier (two lines):** "Shallow emerald water so clear the Wardens say you can read the date on a lost watch. / The oldest Long Watch logbook is kept behind glass here, open to a page about patience."
- **Heard on the reef:** "The Long Watch opened its oldest logbook to a page nobody remembers writing. The ink is still blue."

### Station Six · Gale Harbor
- **Call sign / local name:** Station Six · "the Gale." **Landmark:** Gale Harbor Light; lighthouse, radio mast, windy breakwater.
- **Identity / radio flavor:** lighthouse and Keeper Silas Tull; windiest atoll; first Tidebook notebook kept here; feed is wind, static and Tull's dry voice arriving in pieces.
- **Dossier (two lines):** "The windiest atoll in the Nine, held together by Gale Harbor Light, a radio mast and Keeper Silas Tull. / The first Tidebook notebook was kept at this light; the Pool keeps a blank replacement ready in case the wind wins."
- **Heard on the reef:** "Keeper Tull says the wind is backing. He has told it not to."

### Station Seven · Sunken Spire
- **Call sign / local name:** Station Seven · "the Spire." **Landmark:** lone marker buoy over a drowned volcanic plug; deep-sound cable; divers' float.
- **Identity / radio flavor:** drowned volcanic plug below the waterline; Long Watch says the Bell lies beneath; divers' atoll and deep-sound station; feed is low and echoing, with a pinger underneath.
- **Dossier (two lines):** "A drowned volcanic plug lies below the waterline, marked by one buoy and a deep-sound cable. / Long Watch says the Bell lies under the Spire; the Bureau's circular says otherwise, and the circular is shorter."
- **Heard on the reef:** "The Sexton was logged at the edge of the Wake again. The form has a column for it; nobody likes to fill it in."

### Station Eight · Marlin Cay
- **Call sign / local name:** Station Eight · "the Cay." **Landmark:** single jetty; Auntie Ines's odds board; breakfast griddle.
- **Identity / radio flavor:** smallest atoll; leaping marlin; best breakfast in the Reefs; feed bright and fast over a sizzling griddle, odds read out like school lessons.
- **Dossier (two lines):** "The smallest atoll in the Nine: one jetty, one breakfast counter and Auntie Ines's odds board, all within sight of each other. / Marlin leap in the pass at dawn; the griddle starts earlier."
- **Heard on the reef:** "The Bellwether went by Marlin Cay heading north this morning. Auntie Ines says that is weather, not a tip."

### Station Nine · Kraken Reach
- **Call sign / local name:** Station Nine · "the Reach." **Landmark:** farthest atoll; one jetty, one tall mast; neatly coiled mooring lines.
- **Identity / radio flavor:** farthest atoll; clearest radio signal in the Nine, the Bureau's least favourite fact; "No kraken present. Resident is not a kraken."; feed is impossibly crisp, with no static and the Landlady's tidied moorings in the background.
- **Dossier (two lines):** "The farthest atoll, one jetty, one tall mast and the clearest radio signal in the Nine — a fact the Bureau calls 'provisional.' / There is no kraken here; the Bureau's file says so twice, and the Landlady keeps the mooring lines tidy regardless."
- **Heard on the reef:** "The Landlady had the mooring lines coiled before the mail launch arrived. No bill. That is how you know she is not Bureau."

## 4. Titan dossiers

The six are a closed cycle, `cycle[k mod 6]`, in the order below. **Bureau file name** = canonical display name in feed, UI and formal copy; **fishers' nickname** = dialogue and Overheard only; **Long Watch name** = pre-Bureau lore, optional and never in rules or onboarding. Titans surface at the Wake wherever it lands; atoll habits describe where they go between turns. Pronouns: he/him for The Commodore; she/her for Old Perigee and The Harbourmaster; it/its for The Comma, The Lampwick and The Ledger. Generic word: **titan(s)** in prose, **Titan** in UI labels and headings. Field notes unlock in order: Sighted (1 tag) → I; Documented (3 tags) → II; Certified (6 tags) → III. Bounty-board lines are optional board/radio copy; `GAME_DESIGN.md` bounty rules always apply.

### 4.0 · The Commodore — cycle 0 · grouper · steady → bulldog · he/him
- **Names:** Bureau file **The Commodore** · fishers **the Dock Mayor** · Long Watch **Squire of the Steps**.
- **Look & scale:** Colossal bronze-olive grouper, about 30 ft / 9 m nose to tail — two Station Skiffs end to end. Heavy jaw, a sour, important eye, and one old hat-shaped barnacle on his crown.
- **Habits:** The first titan most Wardens ever tag — and he knows it. Between tides he sulks under Tidebreaker's dock steps; when called he surfaces at the Wake like the rest. Inspects launches as if they were late for an appointment. Fishers say he tells the other titans when the Bureau is coming.
- **Wake:** Wide amber ring, bubbles rising in slow offended puffs, a broad shadow like a barge with opinions.
- **Tug-of-war (phases & tells):** `steady → bulldog`. Phase 1 (0–55%): steady, a slow heavy draw. At 55% he calls — a wet, offended harrumph and a shockwave; bubbles bunch at the ring; style turns bulldog and he hauls down like a door closing.
- **Sample tag remark:** “Tagged the Commodore. He was not pleased. He'll get over it.”
- **Field notes:** Sighted — “Holds court under the Tidebreaker dock steps. The hat-shaped barnacle on his crown is older than the station.” / Documented — “He inspects a launch before he inspects a line. If he snorts, he is listening.” / Certified — “The dock hands say he tells the other titans when the Bureau is coming. Nobody has asked him to stop.”
- **Bounty board (sample):** `THE COMMODORE · base $40 · Tidebreaker's Dock Mayor. He was here first.`
- **Keep unexplained:** Why he sulks at Tidebreaker, what the hat-barnacle remembers, or what he tells the other titans.

### 4.1 · Old Perigee — cycle 1 · manta · jumper → jumper · she/her
- **Names:** Bureau file **Old Perigee** · fishers **the Big Shade** · Long Watch **the Slow Sky**.
- **Look & scale:** Manta about 40 ft / 12 m tip to tip, slate-blue above and pale below, with wingbeats like slow shutters. She carries her own weather: a small cloud, a patch of rain, a change in the light.
- **Habits:** Cruises the drop-offs, lets ordinary fish shelter under her wings, turns her belly to the sun after a tag. The one Titan nobody minds waiting for.
- **Wake:** Pale ring under a moving cloud shadow; bubbles in a slow spiral; a small squall dimples the water, then stops.
- **Tug-of-war (phases & tells):** `jumper → jumper`. Phase 1: jumper. At 55% she calls with a low, rolled organ-note and one slow wingbeat lifts the ring light; she stays jumper. No new style — the call, a brighter ring and visibly thicker weather overhead tell the phase.
- **Sample tag remark:** “Tagged Old Perigee. She took her time about it, and so did I.”
- **Field notes:** Sighted — “She carries her own weather. Today it is one small grey cloud and a good-natured breeze.” / Documented — “When her shadow crosses a station, the glass drops two points and the chowder smells better.” / Certified — “The Long Watch calls her the Slow Sky. She has never once been early, and nobody has ever called her late.”
- **Bounty board (sample):** `OLD PERIGEE · base $50 · Jumper to jumper. Nobody minds waiting for her.`
- **Keep unexplained:** Where she goes between tides, or why her weather always clears within the hour.

### 4.2 · The Comma — cycle 2 · ribbon eel · darter → darter · it/its
- **Names:** Bureau file **The Comma** · fishers **the Question Mark** · Long Watch **the Unfinished Sentence**.
- **Look & scale:** Ribbon eel about 25 ft / 8 m long and as thick as a mooring line, ink-blue with a copper edge. A pale question-mark scar sits behind the gill.
- **Habits:** Curves around mooring chains and drift lines; appears beside a cast line as though finishing someone else's sentence. Never hurries, except when it does.
- **Wake:** Thin copper ring, bubbles in a dotted line, a long S-shaped shadow that curls like a question mark.
- **Tug-of-war (phases & tells):** `darter → darter`. Phase 1: darter. At 55% it curls around the line and calls with a dry click. Its fish icon holds still for exactly one second, UI shows “…” and no input is needed; then it darts again. Tell: the copper ring closes to a loop. The pause is a beat, not a hazard.
- **Sample tag remark:** “Tagged the Comma. It held still for one second, as if to let me finish the thought.”
- **Field notes:** Sighted — “Curled around my line like punctuation. The scar behind the gill is a question mark, or a comma that changed its mind.” / Documented — “At its turn it holds still for one full second. It does not need anything from you; then it is gone.” / Certified — “The Long Watch calls it the Unfinished Sentence. They say the sentence has been running for a very long time.”
- **Bounty board (sample):** `THE COMMA · base $55 · Darter to darter. One-second pause at the turn.`
- **Keep unexplained:** What the unfinished sentence says, who began it, or what the scar is punctuation for.

### 4.3 · The Harbourmaster — cycle 3 · hermit crab · bulldog → steady · she/her
- **Names:** Bureau file **The Harbourmaster** · fishers **the Postbox** · Long Watch **the Toll-Keeper**.
- **Look & scale:** Hermit crab in a shell about 12 ft / 4 m across, crusted with lost buoys, boots, a single red postbox and a brass bell. Claws like dock gates; eyestalks like periscopes.
- **Habits:** Inspects every launch in the Wake; taps hulls, checks mooring lines and sorts flotsam by type. Charges a small toll in whatever you drop; she keeps no boats.
- **Wake:** Small floats bobbing around the ring, a red postbox on a spar, bubbles rising in tidy columns, one knock against the hull.
- **Tug-of-war (phases & tells):** `bulldog → steady`. Phase 1: bulldog, planted and stubborn, like arguing with a mooring post. At 55% she calls — postbox flag snaps up, bell clangs, shockwave — and switches to steady; the line becomes even and unmovable.
- **Sample tag remark:** “Tagged the Harbourmaster. Inspection passed. She kept the loose float and most of my dignity.”
- **Field notes:** Sighted — “Shell like a station office, postbox included. The buoys are not decorations; they are a collection.” / Documented — “She inspects every launch, taps the hull twice and writes nothing down. The postbox is always empty when she leaves.” / Certified — “Long Watch says she keeps everything the Nine loses: buoys, boots, a postbox and one bell nobody has claimed.”
- **Bounty board (sample):** `THE HARBOURMASTER · base $65 · Bulldog to steady. Have your papers ready.`
- **Keep unexplained:** What is in the postbox, whose bell is in her shell, or whether she has ever returned a toll.

### 4.4 · The Lampwick — cycle 4 · angler · runner → darter · it/its
- **Names:** Bureau file **The Lampwick** · fishers **the Night Lamp** · Long Watch **the Answering Light**.
- **Look & scale:** Angler titan about 35 ft / 11 m from lure-stalk to tail, dark olive and rock-mottled. Its lure is a lantern-sized light that matches Gale Harbor Light, flash for flash.
- **Habits:** Collects boats, neatly, by size; does not eat them. Cruises between Gale Harbor and the outer dark, showing a light exactly where the real light is not.
- **Wake:** Warm amber ring, bubbles in a neat row from small to large, a lit-window glow rising under the surface.
- **Tug-of-war (phases & tells):** `runner → darter`. Phase 1: runner. At 55% it calls and its lure sweeps like a lighthouse beam; the arena palette dims, style turns darter. Tell: the glow narrows to an ember and the neat bubble row stops. Dimming is visual only; HUD contrast floors remain.
- **Sample tag remark:** “Tagged the Lampwick. It straightened my fenders before it let me go.”
- **Field notes:** Sighted — “Its lure matches Gale Harbor Light flash for flash. Keeper Tull does not like to talk about it.” / Documented — “It does not eat boats. It collects them, by size, the way a keeper collects brass: neatly, and with labels.” / Certified — “The Long Watch calls it the Answering Light. When the real lamp flashes, something out on the reef flashes back.”
- **Bounty board (sample):** `THE LAMPWICK · base $75 · Runner to darter. It does not eat boats; it collects them.`
- **Keep unexplained:** What its light answers, what is behind the locked door of its collection, or whether Gale Harbor Light ever flashes first.

### 4.5 · The Ledger — cycle 5 · coelacanth · steady → bulldog → runner · it/its
- **Names:** Bureau file **The Ledger** · fishers **the Old Count** · Long Watch **the Long Sum**.
- **Look & scale:** Coelacanth about 30 ft / 9 m, deep as a station door, in bronze-brown armor. Scales run in straight rows like ruled columns of figures; eyes like inkwells.
- **Habits:** Barely moves; rises slowly, settles like a page under glass and counts. Fishers say it always arrives; the Bureau's first entry is dated 1947.
- **Wake:** Deep-indigo ring ruled with fine tick marks, three measured bubbles at a time, a broad shadow square as a closed book.
- **Tug-of-war (phases & tells):** `steady → bulldog → runner` (three phases). Phase 1: steady, 0–55%. At 55% it calls — a heavy double knock like a ledger closing — and turns bulldog. At 80% it calls again — one sharp pen-stroke — and turns runner. Tell: bubbles count in threes; a column of scales turns over at each call.
- **Sample tag remark:** “Tagged the Ledger. Balance owing: one brass tag. Paid in full.”
- **Field notes:** Sighted — “Scales in ruled columns. It moves like a page being turned by someone with time to spare.” / Documented — “The first titan in the Bureau's books, 1947. The Bureau has been counting ever since.” / Certified — “The Long Watch calls it the Long Sum. They will not say what is being added.”
- **Bounty board (sample):** `THE LEDGER · base $150 · Steady, bulldog, runner. Three phases. Always arrives.`
- **Keep unexplained:** What it is counting, what stands in the final column, or what happens when the sum is finished.

**Unlisted residents — optional lore only.** These names may appear in Overheard on the Reef, station colour and optional dossiers, but never in the six-Titan cycle, a Wake, a tug-of-war, a bounty, a stamp or the Titan Tide strip: **the Bellwether** (an old turtle said to head for the next Wake, though she is usually just heading for lunch), **the Almanac** (a whale shark whose spots are read as next tide tables, usually after the tide), **the Landlady** (the giant squid at Kraken Reach who tidies mooring lines; not a kraken), **the Parson** (a sunfish asked for numbers that never answers), **the Grievance** (a stingray said to hold a grudge for exactly one tide), and **the Sexton** (a shadow said to ring the Bell; never hooked, never tagged). If a story needs a seventh hookable titan, it is not optional lore.

## 5. Voices, shows and the radio feed

The feed is deterministic: the **Tide Bulletin** carries all tick-driven dispatches; character and show lines rotate from the same tick/period/atoll data. Player-caused lines (`TAG_SEEN`, `TITAN_ESCAPE`) are not broadcasts: they derive locally from a nearby flag transition or arrive as bounded nearby-viewer frames on a human action, and never fire on the bot path. All spoken lines are captioned in the radio log. Keep the feed clear of results and secrets.

| Voice / show | Role & voice rules | Sample line |
|---|---|---|
| **The Tide Bulletin** | Bureau feed, relayed from Station Nine because that mast is clearest ("provisional," says the Bureau); default voice for all rule-bearing dispatches. Calm mid-century announcer; facts first; never says "I"; never jokes or chats; sign-off "Stand by for the tide." | "This is the Bureau of Titanology. Stand by for the tide." |
| **Deputy Registrar Odile Vane** | Office of the Registrar, Coral Keys; circulars, refusals, stamp notices. Never says "I" — "the Bureau" is the subject; courteous passive voice; favourite word "Noted"; signs "O. Vane, Deputy Registrar." | "Noted. The Bureau is not in a position to confirm the existence of the Bell." |
| **Keeper Silas Tull** | Gale Harbor Light, Station Six; weather and outer-reef reports. Thirty years on the rock; lists weather like a shopkeeper listing stock; understated; occasionally wrong and admits it in the Remarks column. | "Wind's backing. I've told it not to." |
| **Auntie Ines** | Marlin Cay; retired schoolteacher; the Pool's odds explainer on the Tidebook sheet and radio. Warm, firm, moral-instruction cadence; odds come from the reef, not from her; never calls chits money; never shames a call. | "Two to four atolls are in reach, dear. The reef picks. Not me." |
| **Quartermaster Basilio Reyes** | Quartermaster's Table; market and stock broadcasts. Deadpan, brief, fair; prices, stock, scales; never "loot," "deal" or "pity." | "Scales checked. Prices posted. Don't argue with the ledger." |
| **Dr. Amara Osei** | Tidal Survey Section, Coral Keys; Oscillation notes and polite corrections. Precise, footnote-prone, says "strictly speaking"; has never been to sea; no villainy; rechecks her arithmetic, never the Bell. | "Strictly speaking, it is the Sixty-Second Oscillation." |
| **Old Ferrer** | Warden Emeritus, Coral Keys; long memory, the Sixty, old names. Eighty-four, warm and stubborn; remembers every titan he never tagged; says "Able, Baker, Charlie"; resubmits his 1948 catch every year. | "Able, Baker, Charlie, Warden. The Bureau can keep its Alfa." |
| **The Interval Club Hour** | Amateur radio show, one segment per rotation: Station Sixty logs and club news. Cheerful, slightly insufferable, usually right; never paranoid; sends the Bureau a card. | "We are not saying it is a message. We are saying it is on time." |
| **Overheard on the Reef** | Sixty-second gossip item, one atoll per tide, giving every atoll a voice. One observation and one small turn; never mean; never carries a rule or a spoiler. | "Overheard at Kraken Reach: the Landlady coiled the jetty line before breakfast." |
| **The Pelican on the Payroll** | Pelican Shoal, Station Two; "tide marker, Grade II"; never speaks. Presence only: brass leg band, one fish per hour, present at every ribbon-cutting; owed back pay since 1953. Never a talking mascot. | "The pelican has worked for one fish per hour since 1953. The back pay is in committee." |
| **The Keepers' Pool** | Operator of the Tidebook; not a person. Plain, courteous board voice; all Tidebook feed lines are win/loss-neutral and never mention cash. | "The Pool returns 95%; the other 5% keeps the lamps lit." |

### Dispatch table (16 deterministic feed lines, each ≤90 characters)

`{atoll}` and `{titan}` are canonical display names, `{n}` is whole seconds. Lines are complete as written; no line exceeds 90 characters with the longest names (`The Harbourmaster`, `Pelican Shoal`). The feed never announces a slip's result.

| ID | Voice | Trigger | Line |
|---|---|---|---|
| `TIDE_TURN` | Tide Bulletin | Turn, t=0 | The tide turns to {atoll}. {titan} is surfacing at the Wake. |
| `TITAN_SIGHTING` | Tide Bulletin | Surfacing, t=0–2 | Sighting confirmed: {titan} is up at {atoll}. Follow the gold Wake. |
| `WAKE_CAST` | Tide Bulletin | Open water, t=2–45 | The Wake is open at {atoll}. Cast inside the gold ring. |
| `LAST_CALL` | Tide Bulletin | t=45 | Last call. The Hush begins in five seconds. |
| `HUSH` | Tide Bulletin | t=50 | The Hush. {n} seconds to the turn. Hold your line. |
| `STAND_BY` | Tide Bulletin | t=57 | Stand by. The tide turns in three seconds. |
| `TAG_SEEN` | Tide Bulletin | Nearby Warden tags | A Warden has tagged {titan} at {atoll}. The Wake is still up. |
| `TITAN_ESCAPE` | Tide Bulletin | Own or nearby escape | The line slipped at {atoll}. {titan} is still up. |
| `TIDEBOOK_OPEN` | Keepers' Pool | Window open, t=2–45 | Tidebook is open. Slips close in {n} seconds. |
| `TIDEBOOK_LAST` | Keepers' Pool | t=45 | Tidebook: books close in 5 seconds. Sign or tear up your slip. |
| `TIDEBOOK_CLOSED` | Keepers' Pool | t=50 | Books closed. The tide turns in {n} seconds. |
| `TIDEBOOK_SETTLED` | Keepers' Pool | Turn, after settlement | The tide has turned. Check your Tidebook slip for the result. |
| `MARKET` | Basilio Reyes | Once per rotation | Quartermaster's Table: scales checked, prices posted. Don't argue with the ledger. |
| `WEATHER` | Keeper Silas Tull | Once per rotation | Gale Harbor Light: wind's backing. I've told it not to. Seas slight to moderate. |
| `OVERHEARD` | Overheard on the Reef | One per tide; sample atoll | Overheard at Marlin Cay: Auntie Ines says breakfast first, odds after. |
| `INTERVAL_CLUB` | The Interval Club Hour | Once per rotation | Interval Club Hour: Station Sixty logged again. It is not a message. It is on time. |

## 6. Open mysteries — optional lore only

These five are never rules. None changes the Tide Dial, six-cycle, odds, settlement, bounties, stamps, onboarding or forecast. A Warden who never opens a Stations dossier or the radio log must still play every rule correctly. Do not resolve any of them in later copy.

| Mystery | What is on the record | Surfaces only in (optional) | Never |
|---|---|---|---|
| **The Minute Question** | The Bell tolls every 60 seconds; the Bureau calls it the Sixty-Second Oscillation; the circular is eleven pages with all appendices missing; Dr. Osei measured 59.4 s and was asked, courteously, to check her arithmetic. | Dr. Osei feed notes; Tidal Survey footnotes; Stations > Coral Keys; radio log; Overheard. | Explain the Bell, name its maker, let it speak, or mention it in a rule-bearing label. |
| **The Tenth Station** | Bureau stationery is printed to Station Ten; payroll lists a keeper there; nobody has met them; letters sent to Station Ten come back answered, in the wrong ink. | Letterhead and footers in Stations dossiers; Vane circulars; Overheard; Old Ferrer. | Show Station Ten on chart, dial or Tidebook; make it a playable station or tenth atoll; name the keeper. |
| **The Keeper's First Book** | The Tidebook began as a Gale Harbor keeper's private notebook in 1947, with one rule: guess where the Bell will sound. The original is lost; every few seasons a page turns up in a new hand, predictions already correct. | Stations > Gale Harbor; Interval Club lines; Tidebook almanac footer. | Make it a collectible, change odds, or confirm who writes the new pages. |
| **The Unclaimed Stamp ("the Sixty")** | Every Captain's Log has a space for a seasonal stamp the committee has never awarded; Old Ferrer resubmits his 1948 catch every year. | Captain's Log > Titans footer; Old Ferrer feed notes; Stations > Coral Keys. | Award it; make it a stamp slot, rank requirement or reward; confuse it with Full Almanac. |
| **Station Sixty** | For one tide, a second signal carries a calm voice reading five-figure groups that match page and line numbers in Bureau tide tables. Once the Bureau answered "received"; the Bell rang a second late and a titan surfaced at the wrong atoll. Nobody has answered since. | The Interval Club Hour feed lines and radio log only; never the main forecast. | Let a Warden reply, predict the next atoll, alter the real cycle or hotspot, or explain the voice. |

## 7. Tone rules

**North star.** *The sea is not angry. It is keeping office hours.* Warm, wry, slightly strange: a shoestring field bureau beside something enormous, with paperwork. Be sincere about the sea once per screen; let forms, timing and understatement carry the comedy. One joke per three facts, maximum.

**Do.**
- Address the reader as **Warden** or "you"; keep every voice courteous and competent. Eccentric characters are good at their jobs, never punchlines.
- Put the plain rule or action first and flavour second. If a Warden ignores every line of lore, every rule must still be clear.
- Make the strange small and specific: a postbox in a crab's shell, a clerk's wrong ink, one fish per hour. Skip the adjectives.
- Tag, log, release. Titans are residents with habits; the sea is a neighbour with odd hours.
- Let forms, stamps, dockets, the Remarks column and radio checks do the comedy. Use stock phrases sparingly — never two on one screen.
- Keep period texture functional: paper, brass instruments, valve radios, typewriters, launch hulls. No decorative gears, goggles or airships.

**Don't.**
- No eldritch or Lovecraftian material: no cults, sanity, blood, curses, ancient evil, tentacle horror or "the sea hungers." The Bell is never explained and never becomes a god, ghost, alien or doomsday device.
- No colonial or exotic-island clichés: no "tiki," "mystic," "native," "tribal," fake pidgin, eye dialect, cannibals, witch doctors or nuclear/Bikini imagery. The Nine Reefs are mixed, modern communities with their own names.
- No pirates, steampunk, generic fantasy apostrophes, cozy-farming drift or war/combat plotting. "Post-war" means tight rations and surplus gear only.
- No real people, agencies, brands, places or works: no Cousteau-like hero; no NOAA, USC&GS, NATO, BBC or real atolls; no "Old Brass Brains."
- No meanness: never mock bodies, accents, age, belief or eccentricity; no "crazy," "mad" or "ancient curse." Officials are courteous, not villains.
- No modern slang, memes, emoji, catchphrases or RPG jargon: no "boss," "raid," "NPC," "loot," "grind," "OP"; no exclamation pile-ups.

**Cliché and word ban list (fiction and UI copy).** *eldritch, Lovecraftian, cyclopean, blasphemous, non-Euclidean, unnameable, sanity, occult, ancient evil, "the sea hungers," leviathan, monster, beast, boss, raid, NPC, loot, loot box, gacha, pity, player (in-world), arrr/ahoy, pirate, tiki, mystic, native, tribe, witch doctor, cannibal, atomic, "Here be monsters," steampunk, goggles, gears, "Cap'n," "ye," "over and out," jackpot, bet, wager, gamble, cash out, odds boost, lucky streak, hotspot (player-facing), Old Brass Brains, Cousteau, NOAA, NATO.* Exceptions: **Kraken Reach** is a place name, and "no kraken present" is a filing joke, never a creature; **stake** is allowed only as the Tidebook amount; **pity** never appears in copy (use "Guaranteed Epic in {n} crates"); **ticket chip** is the HUD control, never a word for a slip.

**Global English.**
- Rules and controls use plain B1 English: one idea per sentence, essential sentences ≤12 words, common words first. A sentence carrying a rule must make sense without its joke.
- Idioms are flavour only. "Wind's backing," "tide permitting," "five by five," "see reverse" and "the glass is falling" never carry required information; pair them with a plain label such as "The tide turns in 0:12."
- No eye dialect or period slang: no "Cap'n," "ye," "ain't," "feller," "half a mo'." Rhythm and vocabulary carry 1956, not misspelling.
- Use numbers the same way everywhere: `0:37`, `$40`, `10 chits`, `1.9 chits`. Feet and metres appear together in lore only, never beside the clock. Never show "u" in player copy. "Open water" names the phase only; call valid cast targets fishable water or clear water.
- Use culture-light jokes: no baseball/cricket, Thanksgiving, local politics or wordplay that dies in translation. Allow roughly 30% expansion when localising.
- Proper nouns stay exact and untranslated: title, atolls, titans, characters, launches and system names. Translator notes explain the sense of names like The Comma and The Ledger.
- At most one exclamation mark per screen, and only for a real cue ("Bite!"). No all-caps body sentences; caps belong to short labels and Bureau stamps.

**Accessibility rules for copy.**
- Never rely on one sense or one colour: write the state in words ("The Hush · 0:07," "Books closed," "Bite! Tap now.") and pair audio with visible and haptic cues. Caption every radio voice line in the radio log; mark decorative Morse and static `aria-hidden`.
- Reveal text in place, never typewriter-only. Never require reading in the last five seconds before the Turn. Hints queue one at a time, never block input, and can always be skipped.
- The Lampwick's phase-2 dimming changes the arena palette only; HUD text contrast, focus rings and labels never dim. Reduced-motion settings replace animation with a static state; no information is carried by motion, flash or colour alone.
- Icon-only buttons need explicit accessible names with state and value: "Sign slip: 10 chits on Siren Atoll, pays 1.90×." Results use icon plus word, never colour alone.
- Avoid all-caps body text, tiny punctuation, directional-only wording ("the button on the right") and rules baked into images. Name the action: "Dock," "Sign slip," "Set course."
- Write for screen readers and translation: expand abbreviations on first use; no puns in button labels; keep labels meaningful at 200% zoom and 320 px width.

**Never-kill language.**
- Titans are tagged, logged, sketched, stamped and released. A line may slip or a Titan may dive; nobody kills, defeats, slays, shoots, eats or harvests one. Use "tug-of-war" or "hold the line" in flavour copy; "fight" is a mechanics word. No health bars, damage or attack verbs. "Catch" is for ordinary fish; a successful Titan tag is a "tag" or "landing."
- Never say a Titan attacks a launch. The Harbourmaster inspects, the Ledger arrives, Old Perigee waits, the Commodore sulks, the Comma pauses, the Lampwick collects.

**Never-gamble language.**
- The Tidebook is a prediction almanac game. Write "sign a slip," "call the tide," "tear up your slip," "the tide turned at {atoll}," "your slip returns {n} chits." **Stake** is permitted only for the chit amount and the line "Staked {n} chits this session." Never write "bet," "wager," "gamble," "luck," "jackpot," "cash out," "odds boost," "win big," "loser" or "chase."
- State plainly wherever chits appear: "Chits are play money with no cash value." Never pair chits with `$`, prices, purchases or "free" money. No borrowing, auto-slip, pre-filled high stake, re-stake after a loss, red loss flash or streak guilt.
- A no-slip Warden is fully a Warden: "No slip is a valid call." Loss copy is "The sea keeps this one." — warm, never shaming, and never broadcast on the feed. Reserve "sitting out" for the Pool's courtesy line, "No one sits out on the Pool's account."

**Say this, not that (player-facing copy).**

| Do not write | Write instead |
|---|---|
| player | Warden / you |
| monster, beast, boss | titan / resident / {canonical name} |
| kill, defeat, slay | tag / release / land (a tag) |
| fight (flavour) | tug-of-war / hold the line |
| loot box, crate pull, gacha | Supply Crate / "Choose one to keep" |
| pity, pity timer | "Guaranteed Epic in {n} crates" |
| bet, wager, gamble | call the tide / sign a slip ("stake" only for the chit amount) |
| win / lose banners, loser | "Called it" / "The sea keeps this one" / "Right tide, wrong atoll" |
| hotspot, spawn | the Wake / surfaces |
| NPC, bot, other players | Wardens / the fleet |
| shop, store | Quartermaster's Table |
| cash out, prize, jackpot | "returns {n} chits" / ledger (never cash) |
| event, boss fight | Titan Tide / "the Titan is up" / the Wake |
| dead, killed | slipped the line / dived / released |
| Captain [name] | Warden (rank never replaces it) |
| over and out | "over" (reply expected) or "out" (finished) |

## 8. Glossary and naming conventions

| Term | Plain meaning | Where shown |
|---|---|---|
| **The Nine Reefs** | The nine-atoll archipelago; no mainland or outside authority. | Join screen, chart, Stations tab. |
| **Tide** | One 60-second period (numbered `k`; displayed "Tide 4,104"). | Tide Dial, Captain's Log, dockets. |
| **Tide Dial** | The 60-second countdown and phase indicator; shows phase, time to Turn and the Titan Tide forecast. | HUD, top. |
| **Titan Tide** | The fixed six-tide rotation of titans (0–5); also the HUD strip showing the current Titan and next three. | HUD strip; Captain's Log > Titans. |
| **The Wake** | The point where the Bell's note breaks the surface and the Titan rises; gold ring, bubbles, silhouette. Player copy never says "hotspot". | World, chart, compass, dial. |
| **The Hush** | Quiet phase at 50–60 s: books closed, no new Titan hooks, in-progress tug-of-war continues; ordinary fishing still works. | Tide Dial, world, radio, onboarding. |
| **The Turn** | The 60.0 s jump: Wake moves, slips settle, new Titan surfaces. | Tide Dial, result card, radio. |
| **Surfacing / Open water / Last call** | Phases at 0–2 s / 2–45 s / 45–50 s; slips close at 50 s. Open water is the phase only; cast targets are fishable water or clear water. At the Turn show the new Surfacing pill plus headline "The tide turns". | Tide Dial, radio, onboarding. |
| **Titan** | One of six colossal residents; tagged and released, never killed. Lowercase in prose, capital in UI labels. | Everywhere. |
| **Tag** | Attaching a brass tag after holding the tug-of-war; one per Warden per tide; pays bounty; Titan dives. | World, Captain's Log, stamp. |
| **Captain's Log** | Four-tab almanac: Titans, Sea Life, Tidebook, Stations. | Main panel and HUD. |
| **Stamps** | Sighted (1 tag, +$25) → Documented (3, +$50) → Certified (6, +$100); unlocks field notes. | Captain's Log > Titans. |
| **Bounty / weight band** | Cash paid by the Bureau on tag: round(base × band × Wake bonus) to whole dollars, returned in the Tag reply. Band is a server roll from per-titan band odds (default ordinary/trophy/record 85/12/3); weight is flavour/personal best only. | Tag toast, Log, bounty board. |
| **Wake bonus / Stampede** | Crowd at cast: 10–49 Wardens = Wake (+15% bounty, bite −0.2 s); 50+ = Stampede (+30%, bite −0.4 s, promotes band one step). | Beside Tide Dial inside the Wake. |
| **Tidebook** | The Keepers' Pool's prediction almanac and sheet; one slip per tide; never cash. | Ticket chip, sheet, Log > Tidebook. |
| **Tidebook slip** | One signed whole-chit stake (1–min(25, floor(balance))) on a candidate atoll, debited into escrow on signing; change or tear up before 50 s refunds the stake. Returns `floor(stake_chits × 10 × multiplier)` tenths (`multiplier = floor2(0.95/p)`, min 1.01), displayed up to one decimal. | Tidebook sheet, receipt, Log. |
| **Ticket chip** | HUD control showing Tidebook status (open: "Tidebook · closes 0:32"; locked signed: "Slip locked · 0:07"; locked unsigned: "Books closed · 0:07"; balance below 1 chit: "1 courtesy chit at turn") that opens the sheet; never called a "chip" alone; never shows "Next slips". | HUD near Tide Dial. |
| **Chits / courtesy chit** | Tidebook-only play money; 20 per watch; balance and returns held in tenths and shown up to one decimal when needed; whole-chit stakes; at settlement after applying the outcome, if balance_tenths < 10 (too little for a 1-chit stake) the Pool credits +1.0 chit in the same result ("Courtesy chit +1.0 · Balance {balance}"); 95% returned; no cash value. | Tidebook sheet, Log, help. |
| **Dredge / Tide Marks** | Core USE action with its core award and core cooldown; Tide Marks are that core balance, not cash, never mixed with `$` or chits. The six find names (Brass Button, Cracked Buoy Float, Bent Pocket Barometer, Warden's Lost Whistle, Drowned Tide Table, Gilt Sounding Lead) are cosmetic labels for the six core outcome tiers/rewards; say "Dredge find" (never "Tide-find"). | World prompt, Log header and help. |
| **Quartermaster's Table** | Station market and catalogue (Sell, Launches, Crates, Gear); buy or sell only when docked. | Dock action, panels. |
| **Launch** | Launch tier (Station Skiff, Bay Survey Launch, Offshore Cruiser); adds hold space and water access, never speed. | Quartermaster > Launches. |
| **Supply Crate / field upgrade** | Paid crate offering three upgrades; "Choose one to keep"; live odds and guarantee shown; tiers Tackle Tin (← Station Skiff), Surveyor's Crate (← Bay Survey Launch), Deep-Sea Case (← Offshore Cruiser). | Quartermaster > Crates. |
| **Gear skill** | One of six watch-long skills (Reel Speed, Line Strength, Rod Control, Market Sense, Lure Luck, Bite Speed). | Quartermaster > Gear. |
| **Warden rank / Full Almanac** | Visible rank 0–6 from points (see §1); rank 7 requires the 18-point threshold **and** Full Almanac (all 18 Titan stamps). | Nameplate chevrons, Log header, celebration. |
| **Watch / session** | One sitting; in-memory, no account; refresh or close ends it. | Join note, Settings, session-end. |
| **Keepers' Pool** | Lighthouse-keepers' association that runs the Tidebook; not the Bureau. | Tidebook sheet, radio. |
| **the Sixty / Station Sixty / Sixty-Second Oscillation** | Optional lore only: unclaimed seasonal stamp / mystery radio signal / Bureau's official term for the Bell. See §6. | Optional Log footers, Interval Club; never rules. |

**Naming and call-sign conventions.**
- **Atolls and stations.** Use chart names exactly, always in Station order 1–9; call signs are "Station One" … "Station Nine" (atoll names are also used to address a station on radio). Local names ("the Keys," "the Glass," "the Reach") are dialogue only; lowercase "atoll" after a proper name.
- **Wardens.** Call sign auto-assigned as "Warden {n}" (for example "Warden 27"); optional inline edit once at join; ASCII `[A-Za-z0-9 _.-]`, 1–16 characters; empty submit shows "Call sign can't be empty. Use Warden 27 or type one."; written "Warden 27," spoken "Warden Two-Seven." Every rank is addressed as "Warden"; ranks never replace the form of address. Never give the player or fleet a personal name, surname or "Captain."
- **Radio.** Use "over" when a reply is expected and "out" when finished; never "over and out." Example: "Station Six, this is Warden Two-Seven, radio check, over." → "Reading you five by five, Warden. Over." / "Station Six, this is Warden Two-Seven, out." Old keepers say "Able, Baker, Charlie"; the Bureau circular mandates "Alfa, Bravo, Charlie" — optional micro-gag, never required for a rule.
- **Titans.** Use the canonical name with its leading "The" where it exists (Old Perigee has none); pronouns in §4; generic "titan(s)" in prose, "Titan" in UI labels; fishers' nicknames only in dialogue and Overheard, Long Watch names only in optional lore. Never shorten "Old Perigee" to "Perigee" in UI.
- **Dockets and log lines.** `BUREAU DOCKET 4104-C · TAG · CORAL KEYS · 14:32 · WARDEN 27`; log entry `Tide 4,104 · Tidebreaker · 14:32 · Tagged the Commodore. He was not pleased. — Warden 27.` Tide numbers take a comma in copy (`4,104`); `k` is the internal variable.
- **Bureau names.** "Keepers' Pool" (apostrophe after s), then "the Pool"; "Keeper of the Almanac" is rank 7, never shortened to "the Keeper" and never a lighthouse keeper or Pool officer; "Warden Emeritus" is Old Ferrer's honorary title, not a rank; "the Sixty" (stamp) and "Station Sixty" (signal) are never interchanged.
- **Spelling locks.** `The Harbourmaster`, `Harbour Leagues` (with u); `Gale Harbor` (no u); `Tidebreaker` (one word); `Sunken Spire`; `Marlin Cay` (not "Key"); `Coral Keys`; `Quartermaster's Table`; `Captain's Log`; `Tidebook` (one word); `Titan Tide`; `The Hush`; `the Turn`; `the Wake`; `TIDES OF TITANS`. Common nouns follow DESIGN_SYSTEM spelling; proper nouns never change.

**Launch names.**

| Launch | Plain role (build-ready copy) | Notes |
|---|---|---|
| **Station Skiff** | Starting launch. Holds 6 fish. | Owned from the start; badge "Owned." |
| **Bay Survey Launch** | Holds 15 fish. Opens more waters. | Listed at `$100` in `GAME_DESIGN.md`; transactions require docked state. |
| **Offshore Cruiser** | Holds 30 fish. Opens the Deeps. | `$750` proposed, tunable in `GAME_DESIGN.md`; transactions require docked state. |

All launches change hold capacity and water access only; never promise speed. Use full launch names on cards and buttons; "boat" is fine in character speech. Generic term: **launch**.

**Supply Crate naming.** System term **Supply Crate** (two words); tiers **Tackle Tin**, **Surveyor's Crate**, **Deep-Sea Case**; contents **field upgrade**; the pick step is "Choose one to keep"; guarantee copy is "Guaranteed Epic in {n} crates"; keep the odds breakdown and plain odds visible. Never "loot box," "pack," "pull," "pity," "gacha" or "deal."

**Chit naming.** Lowercase **chit / chits**. Stakes are whole chits; balances and returns display up to one decimal when needed: "10 chits", "1.9 chits", "Courtesy chit +1.0 · Balance {balance}". The 20 at start = "session allowance" (or "The Pool gives every Warden 20 chits"); the zero-balance grant = "courtesy chit"; the amount on a slip = "stake"; what comes back = "return" (stake included); "balance"; "net chits." Never coin, token, credit, point, chip, cash or money. **Ticket chip** is only the HUD control and is never shortened to "chip." Never write `$` beside a chit amount, and never put cash and chits in the same sentence.

**Courtesy line placeholder.** `{balance}` is the real post-credit balance: "Courtesy chit +1.0 · Balance 1.0" when 0 remained, "Courtesy chit +1.0 · Balance 1.4" when 0.4 remained — never hard-code 1.0.

## 9. Ready-to-use copy deck

Strings are final copy; `{}` marks a build placeholder. " / " separates alternatives or successive lines; "·" separates items on one line. Numeric examples (`0:37`, `$40`, `19 chits`) show format and are replaced by live values.

### 9.1 Join screen, onboarding and HUD

| Key | Where / when | Copy |
|---|---|---|
| `JOIN_BRAND` | Join screen, top | Small: `OPENWATER PRESENTS` · Wordmark: `TIDES OF TITANS` |
| `JOIN_PROMISE` | Join screen | One shared sea. A Titan every 60 seconds. Cast, tag it, call the next tide. |
| `JOIN_PRIMARY` | Join button | Start your watch |
| `JOIN_CALLSIGN` | Join, inline edit | "You'll join as Warden 27 · Edit" · Label: "Call sign" · Helper: "Letters, numbers, spaces, _ - . · 16 characters." · Empty error: "Call sign can't be empty. Use Warden 27 or type one." · Error: "Use 1–16 characters: letters, numbers, spaces, _ - ." · Buttons: "Use this call sign" / "Cancel" |
| `JOIN_SOUND` | Join screen | Sound: On / Off · Captions: On / Off · Haptics: On / Off (omitted when unsupported) |
| `JOIN_SESSION_NOTE` | Join screen, small | Sessions live in memory — refreshing starts a fresh watch. |
| `JOIN_LOADING` | While core and gameplay data load | Calling Station One… |
| `JOIN_OFFLINE` | Load failed | No answer from Station One. · Check your connection and try again. · Button: "Try again" |
| `ONBOARD_1_CAST` | Step 1: Cast | Touch: "Tap the water to cast." / Desktop: "Click the water or press Space to cast." · If moving: "Stop to cast." |
| `ONBOARD_2_CATCH` | Step 2: Catch | Bite: "Bite! Tap now." / Desktop: "Bite! Click now." · Reel: "Hold to keep the fish in your bar." · Landed toast: "Logged." |
| `ONBOARD_3_TIDE` | Step 3: Read the tide | The tide turns in {mm:ss}. A Titan is up at {atoll} — follow the gold Wake. |
| `ONBOARD_4_TITAN` | Step 4: Titan | Inside Wake: "Cast in the Wake!" · Bite: "Bite! Tap now." / Desktop: "Bite! Click now." · Reel: "Hold to keep the Titan on the line." |
| `ONBOARD_5_TIDEBOOK` | Step 5: Tidebook | "The Pool gives every Warden 20 chits. Pick where the tide turns next." · Sheet caption: "Chits are play money. No cash value." · Only in an open window before 0:50, never during the Hush · If books closed: "Books are closed for this tide. Next slips open in {mm:ss}." |
| `ONBOARD_6_DOCK` | Step 6: Dock | Dock to sell your hold and refit. |
| `ONBOARD_HUSH` | Join at t ≥ 50 | The Hush — the tide turns in {mm:ss}. Watch the dial. |
| `ONBOARD_DONE` | After step 6 or skip | Hints collapse into the "?" Help button; Settings offers "Hints: On / Off." Hints never block input. |
| `HUD_DIAL` | Tide Dial | `TIDE TURNS IN 0:37` · Phase labels: `SURFACING` / `OPEN WATER` / `LAST CALL` / `THE HUSH · 0:07` · At Turn: new `SURFACING` pill + headline "The tide turns" · Accessible: "Tide Dial: 37 seconds to the turn." |
| `HUD_TITAN_TIDE` | Forecast strip | `TITAN TIDE` · `NOW: THE COMMODORE` · `NEXT: OLD PERIGEE IN 0:42` |
| `HUD_WAKE` | World marker and prompt | `THE WAKE · TIDEBREAKER` · Prompt: "Cast in the Wake." |
| `HUD_CROWD` | Beside dial, inside Wake | 10–49: "34 Wardens at the Wake · Wake bonus +15%" · 50+: "52 Wardens at the Wake · Stampede +30%" |
| `HUD_CHIP` | Ticket chip | Open t<50: signed "Siren Atoll · 10 chits · 0:18" · balance below 1 chit "1 courtesy chit at turn" · else "Tidebook · closes 0:32" · Closed t≥50: signed "Slip locked · 0:07" · balance below 1 chit "1 courtesy chit at turn" · else "Books closed · 0:07" |
| `HUD_WALLET_HOLD` | Wallet, hold, marks, rank | "$128 cash" · "Hold 3/6" · "Tide Marks 12" · "Deputy Warden · 0 stamps" |
| `HUD_ACTIONS` | Context action prompts | Cast · Reel in · Hook · Hold to reel · Tag · Dock & sell / Dock · Set course · Dredge |
| `HUD_RADIO_PANELS` | Radio and settings labels | "Radio" with "Bureau feed" / "Nearby" · Settings & Help sections: "Sound & feel", "Controls & reading", "Help", "About" |
| `FIRST_CAST` | Toast on first cast of a watch, once | Your line is out, Warden. Welcome to the Nine Reefs. |

### 9.2 Tidebook and Quartermaster's Table

Tidebook result and slip copy appears on the sheet, result card and Log only; never broadcast outcomes on the feed. Quartermaster copy covers empty, away, locked, sold-out and cash-short states.

| Key | State / element | Copy |
|---|---|---|
| `TB_HEADER` | Sheet header and explainer | "Tidebook · Tide {k}" · "Where will the tide turn next?" · Rule line: "The tide turns to the atoll where the Wake surfaces. Odds come from the reef's geometry, not the crowd." · Candidate line: "{atoll} · {pct}% · pays {multiplier}× (stake included)" · Crowd line: "Wardens' split: 62% Siren Atoll · 38% Tidebreaker (as of 0:18)." |
| `TB_OPEN` | Open, no slip | Stake label: "Chits" · Helper: "Choose 1–{max} chits. A lower stake is as easy as a higher one." · Primary: "Sign slip" · Draft: "Sign slip · 10 chits" · Secondary: "Tear up slip" · Receipt: "Slip stamped: Siren Atoll · 10 chits · pays 1.90× · returns 19 chits. Books close in 0:18." |
| `TB_TORN` | Slip torn up before close | Slip torn up. Stake returned. |
| `TB_FOOTER` | Persistent footer and session line | "Chits are play money with no cash value. The Pool returns 95%; the other 5% keeps the lamps lit." · "Staked 12 chits this session." |
| `TB_CLOSED` | Books closed | "Books closed. The tide turns in 0:07." · Joined in Hush: "Books are closed for this tide. Next slips open in 0:06." |
| `TB_WIN` | Result: called it | "The tide turned at Siren Atoll. Your slip returns 19 chits (+9)." · "Balance: 29 chits. Next window is open." · A 1-chit stake at 1.90× reads "returns 1.9 chits (+0.9)". |
| `TB_LOSE` | Result: missed | "The tide turned at Gale Harbor. The sea keeps this one." · "Balance: {balance} chits. Next window is open." · At settlement after applying the outcome, if balance_tenths < 10 add "Courtesy chit +1.0 · Balance {balance}" in the same result. No red flash. |
| `TB_NO_SLIP` | Turn, no slip signed | The tide turned at {atoll}. |
| `TB_NO_CHITS` | Balance below 1 chit before signing | "Not enough chits for a slip. One courtesy chit arrives at the turn." · Chip: "1 courtesy chit at turn" · At settlement: "Courtesy chit +1.0 · Balance {balance}" |
| `QM_SELL_EMPTY` | Sell tab, docked, hold empty | Your hold is empty. The Quartermaster is not offended. |
| `QM_SELL` | Sell tab, docked with fish | Sell all · ${total} |
| `QM_AWAY` | Any transaction while away from dock | "Dock at a station to buy or sell. Nearest: {station} · {distance}." · Button: "Set course" |
| `QM_LAUNCH_CARDS` | Launches tab cards and helper | "Station Skiff · Owned · Holds 6 fish." / "Bay Survey Launch · {price} · Holds 15 fish · Opens more waters." / "Offshore Cruiser · {price} · Holds 30 fish · Opens the Deeps." · Helper: "Launches add hold space and open new waters. Sailing speed is the same for all." |
| `QM_ERRORS` | Launches / crates errors | Cash short: "Not enough cash. You need ${shortfall} more." · Tier order: "The Offshore Cruiser needs the Bay Survey Launch first." · Owned: "Owned · Active" · Locked crate: "Needs {launch}." · Sold out: "Sold out." |
| `QM_CRATES` | Crates tab | "Choose one to keep." · "Guaranteed Epic in {n} crates." · "Epic or better: {pct}%." |
| `QM_GEAR` | Gear tab empty / sample row | Empty: "No upgrades yet. Open a Supply Crate and choose one to keep." · Row sample: "Reel Speed · +{pct}% · Catches come in faster." |
| `ERR_CAST` | World cast rejected | Locked zone: "Needs Bay Survey Launch" · Hold full: "Hold full — dock at {station} to sell." · Button: "Set course" |

### 9.3 Captain's Log, connection and session end

| Key | State / element | Copy |
|---|---|---|
| `LOG_HEADER` | Captain's Log header | `CAPTAIN'S LOG` · Tabs: "Titans / Sea Life / Tidebook / Stations" · Rank line: "Linekeeper · 4 stamps" · Session clock: "Session 14:32" · Tide Marks help: "Tide Marks come from Dredge. They are a score, not cash." |
| `LOG_TITANS_EMPTY` | Titans tab, none yet | "No Titans logged yet. The next one rises in {mm:ss}." · Unknown entry: "Unrecorded" · Stamp slots: "Sighted 1 / Documented 3 / Certified 6" · Field notes empty: "Field Note I unlocks with the Sighted stamp." |
| `LOG_SEALIFE_EMPTY` | Sea Life tab, none yet | "No sea life recorded yet. Cast in clear water to begin your list." · Unknown row: "Not yet recorded." |
| `LOG_TIDEBOOK_EMPTY` | Tidebook tab, no slips | "No slips yet. Your first slip is on the Bureau." · Landing row: "Yet to call" / "Called right 2×" |
| `LOG_STATIONS_EMPTY` | Stations tab, none visited | "No stations visited yet. Dock at any station to open its file." · Badges: "Visited" / "Not yet visited" · Unvisited entry shows the station's "Heard on the reef" line; after docking it shows the two-line dossier. |
| `LINK_RECONNECT` | Auto-reconnect, up to 3 s | Reconnecting… 3 s |
| `LINK_BACK` | Reconnected | Back on the air. |
| `LINK_ENDED` | Reconnect failed / session lost | Title: "This watch has ended." · Body: "Sessions live in memory, so this watch cannot be rejoined." · Button: "Start a fresh watch" · No coda on the card. |
| `SESSION_LEAVE` | Leave-watch confirmation | Title: "End this watch?" · Body: "Your wallet, stamps and chits end with this watch. Sessions live in memory." · Buttons: "End watch" / "Stay" |
| `RADIO_OFFLINE` | Radio feed unavailable | Static. The tide keeps turning without us. |

## 10. Canon guardrails for other writers

- **Never invent names for:** the player or fleet Wardens (call signs only); the pelican (always "the pelican" or "tide marker, Grade II"); the Bell; the Tide Bulletin's announcer; or new named keepers, clerks, captains or residents. Only the named people in §5 may speak; everyone else is a role. No "Warden Jane," "Captain Smith," "Old Man [Name]," or chosen-one surname.
- **Never add a seventh hookable titan.** The roster is exactly six in fixed cycle order. The Bellwether, Almanac, Landlady, Parson, Grievance and Sexton stay lore-only residents (§4): no Wake, phase, bounty, stamp, forecast glyph, fight or UI card.
- **Never add a tenth atoll or playable station.** Nine atolls, Stations One–Nine, exact order and spellings. Station Ten exists only as a paperwork mystery: no chart marker, dock, candidate, dossier card or Tidebook entry.
- **Never call a titan** a monster, beast, boss, leviathan, kraken, god, demon, cryptid or NPC; never say kill, defeat, slay, shoot, eat, harvest or farm. Use "titan," "resident" or the canonical name; the verbs are tag, log, release. "Old Perigee" never "Perigee" in UI.
- **Never put a kraken in Kraken Reach** or anywhere else. Kraken Reach has no kraken; the Bureau's file says so twice, and the Landlady is a giant squid who is not a kraken. No tentacle threat, no "release the kraken" joke.
- **Never explain or resolve** the Bell, the Minute, Station Sixty, Station Ten, the wrong-ink replies, the Keeper's First Book's new pages, the Unclaimed Stamp, what the Ledger counts, what the Lampwick's light answers, where Old Perigee's weather goes, what the Harbourmaster's postbox holds, what the Comma's sentence is, or why the Commodore sulks. Optional lore only; never a rule or a gate.
- **Never import real names, brands, agencies, people, works or real atolls:** no Cousteau, NOAA, USC&GS, NATO, BBC, "Old Brass Brains," real reefs or real living people; no real religious or cultural practices as decoration. No Moby-Dick, Captain Nemo, Davy Jones, Cthulhu, Atlantis, Neptune or Poseidon; no "Bikini," "tiki" or "South Pacific" as a stand-in for the Nine Reefs.
- **Never contradict the session frame:** no cross-watch persistence, accounts, leaderboards, saved collections or prior-watch memory for the player; no lore that kills or eats a titan, gives chits cash value, lets cash enter the Tidebook, or confirms the Bell. A Warden's previous watch is never remembered in-world.
- **Never vary locked terms:** `Tides of Titans` as the in-game wordmark; The Harbourmaster and Harbour Leagues with u; Gale Harbor without; Keepers' Pool; Titan Tide; Tidebook; Tidebook slip; chits; ticket chip; Tide Marks; the Hush; the Wake; the Sixty versus Station Sixty. Never "Tidebook bet," "Tidebook ticket," "fish coins," "boss fight," "spawn point" or "hotspot" in player copy. Never "Sail here" (use Set course), "Tide-find" (use Dredge find), "Old tide fight" (use Still on the line), "Next slips" on the ticket chip, or "Supply Crate Pick-One" (use the crate name or Open Supply Crate).
- **Never use lore-only names as gameplay labels:** no Titan Tide entry, stamp, Wake marker, launch, crate, gear skill, atoll, station or forecast glyph for Bellwether, Almanac, Landlady, Parson, Grievance, Sexton, Station Sixty or Station Ten. No "the Sixty" stamp slot or reward.
- **Never use "player," "boss," "loot box," "bet" or "monster" in player-facing copy;** use §7 replacements. In design documents those meta terms are allowed when clearly not quoted UI.
- **When in doubt:** plain label first, lore second; one joke per three facts; leave the mystery alone; stamp it and file it.
