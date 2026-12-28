# Open Design selection — "Bureau of Titanology"

**For:** design/DESIGN_SYSTEM.md, design/prototype/, and `.open-design.json` (the main agent writes the binding; this file does not).
**Catalogue:** `~/.open-design-skill/repo`, HEAD `cf58d385` (2026-12-18), skill workflow at `~/.agents/skills/open-design/SKILL.md`.
**Method:** read the full `DESIGN.md` for 14 candidate systems (all six named plus print/artistic/archival/game-adjacent finds), full `SKILL.md`/frontmatter for candidate templates/skills, and the craft bodies they require. Contrast ratios below are computed WCAG 2.x relative-luminance ratios from the hex values in each `DESIGN.md`/`tokens.css`.
**Not in catalogue:** there is no `skills/storytelling` entry in this clone; `storytelling` exists only as a design system (`design-systems/storytelling`).

---

## 1. Recommendation

**Bind `kami` (design system) + `emil-design-eng` (skill, `mode: prototype`)**, then layer the required craft: `animation-discipline`, `accessibility-baseline`, `typography`, `anti-ai-slop`; recommended supplemental craft: `state-coverage`, `color`, `laws-of-ux`, `typography-hierarchy`.

Why this pairing:
- **`kami` is the only evaluated system that is already both print-grade paper and a coherent dual surface.** It gives warm parchment + ivory + ink-blue + a 4-level warm text ramp, explicit `Deep Dark #141413` / `Dark Surface #30302e` tokens, 1px ring/whisper elevation, solid-hex tag fills, tabular numerals, and a strict no-gradients/no-cool-grays rule. That is the field bureau's almanac desk and the night instrument panel from one token set; its reserve is what makes a stamped red, brass, and paper texture feel authored rather than decorative.
- **`kami` is not yet pulp enough on its own.** Its identity is international museum print, not 1950s coastal radio bureau. We keep its paper/ink/night skeleton and extend it narrowly: Fraunces + Public Sans for phone legibility, a warm stamp red, brass, kelp, and a warm night HUD ramp (below). This is an explicit, documented extension, not a new system.
- **`emil-design-eng` is the only candidate whose body is about making a live, interruptible interface feel right** (button response, origin-aware popovers, enter/exit, gesture drag, performance, reduced motion). It forces no wrong artifact shape, unlike the landing/gamified templates, and its four required craft files cover exactly the risks here: live 60 s beat motion, phone accessibility, type, and anti-AI-slop.
- **Reject binding `hud` or `wired` as base:** `hud` is dark-only with 8–10 px micro-labels and phosphor green; `wired` is cold pure black/white broadsheet with proprietary fonts. `atelier-zero` has the right warmth but fails AA out of the box and is a collage landing-page system. Use all three as reference only.

**Exact binding (`.open-design.json`, project root):**

```json
{
  "version": 1,
  "designSystem": {
    "slug": "kami",
    "path": "design-systems/kami"
  },
  "skill": {
    "slug": "emil-design-eng",
    "path": "skills/emil-design-eng",
    "kind": "skill",
    "mode": "prototype"
  },
  "boundAt": "2026-12-22T00:00:00Z"
}
```
Set `boundAt` to actual UTC bind time. `skill.kind` is `"skill"` (not `"design-template"`) because it lives under `skills/`; `mode` mirrors `od.mode: prototype`.

**Fallback binding (only if the main agent needs a template seed):** `kami` + `gamified-app` (`"path": "design-templates/gamified-app"`, `"kind": "design-template"`, `"mode": "prototype"`); required craft `state-coverage`, `animation-discipline`. Use its phone-frame/stage scaffolding only — its workflow produces three static habit-tracker frames and its example uses glassmorphism, gradients, pill chips, and pastel quest tiles, all of which must be overridden with the tokens below. Secondary base fallback if `kami` is rejected: `warm-editorial` (warmth + explicit phone rules; no dark tokens, 3.57 muted contrast and 4.41 button contrast need darkening), never `atelier-zero`.

---

## 2. Design-system evaluation (5 = best; equal weights; total /30)

| System (slug) | Pulp/nautical bureau identity | Phone legibility | Contrast / a11y | Dark HUD vs paper | Originality vs AI look | Canvas-art fit | Total | Verdict |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| **kami** | 4 | 3 | 5 | 4 | 5 | 5 | **26** | **Base.** Print/ink-blue/warm neutrals + real dark tokens; extend warmth & type. |
| warm-editorial | 4 | 4 | 3 | 1 | 3 | 4 | 19 | Fallback base; terracotta+cream is a common editorial AI trope; no dark. |
| wired | 3 | 4 | 4 | 2 | 4 | 2 | 19 | Hairline/kicker reference only; cold b/w broadsheet, proprietary fonts. |
| editorial | 2 | 3 | 5 | 1 | 2 | 3 | 16 | Generic magazine; pure white/black, near-black "primary" is not an accent. |
| atelier-zero | 4 | 2 | 1 | 2 | 4 | 2 | 15 | Palette/annotation reference; fails a11y, landing-page posture. |
| hud | 2 | 2 | 5 | 1 | 2 | 3 | 15 | Overlay-layout reference; neon fighter-jet, no light/paper mode. |
| paper | 2 | 3 | 3 | 1 | 1 | 3 | 13 | Auto-generated; purple secondary contradicts; "paper" in name only. |
| vintage | 2 | 1 | 3 | 1 | 2 | 2 | 11 | 1990s Windows teal/silver + Silkscreen pixel font; wrong decade, poor phone body. |
| fantasy | 2 | 1 | 2 | 1 | 2 | 2 | 10 | Medieval tavern (New Rocker); wrong era, costume-y, weak contrast. |
| publication | 2 | 2 | 1 | 1 | 2 | 2 | 10 | Purple #A855F7 + Nunito/Oswald; blog/newsletter. |
| artistic / retro | 2 | 2 | 1 | 1 | 2 | 2 | 10 / 9 | Limelight/Macondo + blue/purple defaults; not a bureau. |
| storytelling | 2 | 2 | 1 | 1 | 1 | 2 | 9 | AI-default blue #3B82F6 + purple #8B5CF6 + Abril Fatface. |
| dithered / skeuomorphism | 2 | 2 | 2 | 1 | 1 | 2 | 10 | Texture instincts only; generic palettes/type; dithered static at 3.68 / 4.23. |

**Evidence behind the scores (all computed from source hex):**
- **kami:** parchment `#f5f4ed` vs ink `#141413` **16.72:1**; fg-2 `#3d3d3a` 9.88; olive `#504e49` 7.54; stone `#6b6a64` 4.92; ink-blue `#1b365d` 10.99; ivory-on-ink **11.51**; Deep Dark `#141413` / ivory `#faf9f5` 17.50; Dark Surface `#30302e` / ivory 12.55. **Defect found:** `--accent-light #2d5a8a` is only **2.33:1** on `#1f1e1b` (1.85:1 on `#30302e`), despite being documented as "links on dark surfaces" — override for dark HUD. Semantic tokens work on paper: success `#4a6b3a` 5.51, warn `#8a6b1f` 4.53, danger `#8a3a30` 6.98. Base body is 14px serif, so phone UI must add a sans/16px floor (below).
- **atelier-zero:** warm stock `#efe7d2` + ink `#15140f` 14.95 is excellent, but coral `#ed6f5c` with white label is **2.99:1**, ink-faint `#8b8676` on paper is **2.95:1**, mustard `#e9b94a` on paper is 1.48:1, olive `#6e7448` 4.00:1; plus 9.5–11px microcopy, 130px section padding, fixed side rails, oversized display. It is a studio annual report, not a two-thumb HUD.
- **warm-editorial:** `#FAF7F2`/`#1C1A17` 16.25, forest 7.20, but muted `#8A817A` **3.57:1** and terracotta `#C0512F` with off-white **4.41:1** (just under AA); no dark tokens, no print texture/ledger language; GT Sectra/Söhne are proprietary.
- **hud:** data colors pass on `#0A0A0A` (green `#00FF41` 14.5:1, amber 11.4:1, tertiary 5.85:1), but typography bottoms out at 8–10px uppercase labels, no light mode by design, phosphor-green-on-black is the generic sci-fi HUD and clashes with warm canvas art. Borrow only overlay clustering, edge anchoring, and label+shape+color redundancy.
- **wired:** ink `#1a1a1a` on white 17.40:1, link blue `#057dbc` 4.50:1; pure `#000/#fff`, zero radius, custom proprietary faces, no warmth or dark/paper duality. Borrow hairline rules and mono kickers.
- **generic systems:** `vintage` teal-on-silver 2.62:1 + Silkscreen everywhere; `paper` purple `#8B5CF6` on white **4.23:1**; `editorial` pure white + black with no accent; `storytelling` blue 3.68 / purple 4.23 with white; `fantasy` gold `#FDC800` on white **1.56:1**; `artistic`/`retro` blue 3.68 / purple 4.23; `publication` purple 3.96. None model the dark-HUD-over-canvas + light-paper duality.
- **Only kami and warm-editorial treat warm grays as a rule.** kami's explicit "no cool grays, never `#ffffff` page, no gradients/glass, solid hex tag fills, tabular-nums" is the strongest anti-slop specification in the catalogue and directly supports the brief's "not grimdark, not childish, warm, wry, slightly strange".

---

## 3. Template / skill evaluation and binding choice

| Candidate (slug) | Path / kind / mode | Required craft (`od.craft.requires`) | Evaluation |
|---|---|---|---|
| **emil-design-eng** | `skills/emil-design-eng` · skill · prototype | `animation-discipline`, `accessibility-baseline`, `typography`, `anti-ai-slop` | **PRIMARY.** 706-line local design-engineering body: button response, never animate from `scale(0)`, origin-aware overlays, enter with `@starting-style`, interruptible CSS transitions, drag/fling/dismissal, reduced motion, performance. No forced artifact shape; fits a live canvas game on desktop+phone. |
| gamified-app | `design-templates/gamified-app` · design-template · prototype | `state-coverage`, `animation-discipline` | **FALLBACK.** Only game-adjacent template: dark showcase stage, three 360×780 phones, bottom tab bar, quest tiles. But it is three static habit-tracker frames, no desktop/canvas, and its example bakes in glass ribbon, pastel tiles, gradients, pill chips. Needs heavy override. |
| web-prototype | `design-templates/web-prototype` · design-template · prototype | none declared in frontmatter | Desktop marketing seed (hero → features → CTA layouts); wrong genre, not phone/game. |
| mobile-app | `design-templates/mobile-app` · design-template · prototype | `state-coverage`, `animation-discipline` | Accurate iPhone 15 Pro frame + 6 screen archetypes; useful reference for device chrome only, one static screen, no desktop/live canvas. |
| mobile-onboarding | `design-templates/mobile-onboarding` · design-template · prototype | `state-coverage`, `animation-discipline`, `accessibility-baseline`, `form-validation`, `laws-of-ux` | Three-screen sign-in/onboarding; brief says no accounts and strong first minute, so irrelevant as base. |
| sprite-animation | `design-templates/sprite-animation` · design-template · prototype | none declared | Pixel explainer slide (keyframes, glitch, pixel mascots) for a video frame; would push pixel/8-bit look that conflicts with 1950s print bureau. |
| animate | `skills/animate` · skill · utility | none declared | Emil Kowalski motion implementation helper (easing/springs/interruption); narrower subset of emil-design-eng, no UI/layout guidance. |
| apple-hig | `skills/apple-hig` · skill · design-system (stub) | n/a | Stub pointing to upstream `raintree-technology/apple-hig-skills`; useful thumb-zone/safe-area context only; requires separate install. |
| critique | `design-templates/critique` · design-template · prototype | none; `design_system.requires: false` | Full local 5-dimension review report artifact (philosophy/hierarchy/detail/function/innovation). Use as post-build audit, not base. |
| design-review / plan-design-review | `skills/design-review`, `skills/plan-design-review` · stubs | n/a | Pointers to `garrytan/gstack`; upstream install needed. Not usable as workflow body here. |
| design-md | `skills/design-md` · skill · design-system (stub) | n/a | Pointer to `google-labs-code/skills`; main agent should author `design/DESIGN_SYSTEM.md` directly from kami + this research. |
| taste-skill | `skills/taste-skill` · skill · prototype | `typography`, `color`, `anti-ai-slop`, `animation-discipline` | Explicitly "landing pages, portfolios, redesigns… not dashboards, not multi-step product UI"; skip. |
| storytelling | no `skills/storytelling` | n/a | Absent; its design system was rejected above. |

**Execution notes for the bound pair:** read `design-systems/kami/DESIGN.md` then `skills/emil-design-eng/SKILL.md`; craft conflicts resolve in Open Design order — tokens from kami win where they collide (e.g. kami's 8px default radius, warm grays, no-glow elevation), emil's craft governs interaction behavior (interruptible transitions, `@starting-style`, no `scale(0)`, origin-aware sheets/popovers, reduced motion). `emil-design-eng` is a local full skill, not a stub.

---

## 4. Instantiating "Bureau of Titanology" from kami

**Direction in one line:** a 1950s hydrographic field bureau's almanac desk by day (warm paper, ink-blue chart print, stamped vermilion, brass, typewriter data) and its night instrument panel over the live sea by dusk (warm ink-black, ivory, brass, sea-cyan); never neon, glass, or generic dark dashboard.

### 4.1 Color tokens (full palette)

| Token | Hex | Role | Contrast / use note |
|---|---|---|---|
| **Almanac / paper (light) — from kami, extended** |
| `--paper` | `#F5F4ED` | Page/sheet background (kami parchment) | Never `#ffffff`; ink `#141413` on it **16.72:1** |
| `--paper-ivory` | `#FAF9F5` | Cards, lifted forms (kami ivory) | ink 17.5:1 |
| `--paper-manila` | `#E9E0CC` | Ledger header bands, form fields, index tabs (new) | ink 14.0:1; ink-2 8.3:1; meta 4.13 (avoid meta here) |
| `--paper-sand` | `#E8E6DC` | Secondary buttons, pressed/filter chips (kami warm sand) | ink 14.73:1 |
| `--paper-edge` | `#D8D0BD` | 1px rules, chart grid, paper edges (new; kami border family) | 1.39:1 — decorative/non-text only |
| `--ink` | `#141413` | Primary text (kami Near Black) | 16.72:1 on paper |
| `--ink-2` | `#3D3D3A` | Secondary text, table headers (kami Dark Warm) | 9.88:1 |
| `--ink-muted` | `#504E49` | Captions, ledes (kami Olive) | 7.54:1 |
| `--ink-meta` | `#6B6A64` | Metadata, form numbers, timestamps (kami Stone) | 4.92:1 — min 12px, never long body |
| `--sea-ink` | `#1B365D` | **Single UI accent**: primary buttons, links, active tab, section numbers, focus (kami Ink Blue) | 10.99:1 on paper; ivory label on fill 11.51:1; cap ≤5–10% of surface |
| `--sea-ink-active` | `#142A48` | Pressed/darker state (kami) | 13.09:1 |
| `--stamp-red` | `#B23A2B` | **Project extension.** Stamp/seal ink, "FILED", urgent tide/alert text on paper, danger emphasis | 5.39:1 on paper, ivory label on fill 5.64:1 (deepened from atelier-zero coral to pass AA) |
| `--kelp` | `#4A6B3A` | Success / settled / logged (kami success) | 5.51:1 on paper |
| `--brass` | `#A97A1F` | Brass instrument ticks, tier pips, 1px ornaments (new) | 3.47:1 on paper — **non-text / ≥24px graphics only**; text variant `--brass-deep #8A6214` (4.96:1) |
| `--amber` | `#8A6B1F` | Caution / warning (kami warn) | 4.53:1 on paper — 14px+ or icon+label |
| `--tag-bg` | `#E4ECF5` | Tag/chip fill, solid hex (kami; no rgba) | sea-ink text on it; no alpha tints |
| **In-game HUD (dark, over canvas) — from kami deep tokens, extended** |
| `--night` | `#141413` | HUD base / chrome bars (kami Deep Dark; ≤92% opacity over canvas if needed) | Warm near-black, never `#000`; foam on it 16.72:1 |
| `--night-raised` | `#1F1E1B` | HUD control wells / dispatch strips (new) | foam 15.12:1 |
| `--night-panel` | `#30302E` | Raised panels, sheet headers (kami Dark Surface) | foam 11.99:1 / ivory 12.55:1; 1px `--night-rule #3D3B35` |
| `--foam` | `#F5F4ED` | Primary HUD text and key numerals | 16.72:1 on night |
| `--foam-2` | `#C9C5B8` | Secondary HUD text, labels | 10.68:1 on night |
| `--foam-muted` | `#9A968A` | HUD metadata, inactive tab labels | 6.24:1 on night — min 12px |
| `--hud-sea` | `#8FC1DD` | HUD navigation, route, progress, links (replaces failing `--accent-light`) | 9.52:1 on night; 8.6:1 on raised |
| `--hud-brass` | `#E7B85C` | Dial hand/major ticks, Titan tier, selected ring | 10.01:1 on night |
| `--hud-stamp` | `#F07A62` | Alert/tide-final-10s, urgent badge | 6.73:1 on night; never used as a button fill |
| `--hud-kelp` | `#8FC9A4` | Success/settled/bite-confirmed on dark | 9.71:1 on night |
| `--scrim` | `rgba(20,20,19,0.62)` | Backdrop behind sheets/modals | No blur/backdrop-filter; text never sits on scrim |

**Color rules:** one brand accent (`--sea-ink`; `--hud-sea` in HUD) per screen, ≤2 visible accent uses; stamp red / brass are semantic/jewelry, never primary CTA fills; never use `#00FF41`, `#0A0A0A`, Tailwind indigo, blue→purple gradients, pure `#fff/#000`; never use `--accent-light #2D5A8A` on dark; dark/paper accent pairs must be checked against the computed pairs above.

### 4.2 Typography (open-source, self-hostable woff2; replace kami's single Charter stack for phone legibility)

| Role | Family (license) | Weights / specs |
|---|---|---|
| Display / masthead / Titan names / stamp seals | **Fraunces** (SIL OFL, variable) | 600 for headings, 700 for stamps/masthead; `opsz` auto, optional `SOFT 30–50`, `WONK 1` only on logotype/stamps; fallback Georgia, `Times New Roman`, serif. No italic paragraphs. |
| UI / body / forms / buttons | **Public Sans** (SIL OFL, USWDS) | 400 body, 500 UI, 600 buttons/labels, 700 rare emphasis; fallback `system-ui, -apple-system, Segoe UI, sans-serif`. Phone body min 16px. |
| Data / dispatch / form numbers | **IBM Plex Mono** (SIL OFL) | 400/500/600; `font-variant-numeric: tabular-nums` for tide countdown, cash, distances, ledger columns, tier counts; uppercase labels +0.08em tracking. Fallback `ui-monospace, Menlo, Consolas`. |

Scale (phone → desktop): Display 32 → 44/48 (Fraunces 600, lh 1.08–1.15); H1 24 → 32; H2 20 → 24; H3 18 (Public Sans 600 or Fraunces 600); Body 16 / lh 1.5; dense table 14 / 1.4; label 12 Public Sans 600 uppercase +0.06em; mono data 12–14 / lh 1.3; micro 11 absolute floor (metadata only). Headings sentence case; stamps/form refs uppercase. Do **not** use Inter/Roboto/system-ui for display, Playfair Display, Abril Fatface, or Neue Rocker. Explicit kami override: bolder display weights (600/700) and a separate sans are allowed because phone HUD/body legibility outranks kami's 500-only print rule; keep kami's single-weight calm inside almanac body copy.

### 4.3 Spacing, radius, elevation, texture

- **Spacing:** 4px base — `4, 8, 12, 16, 20, 24, 32, 40, 48, 64`; phone gutter 16, desktop 24–32; sheet padding 16 phone / 24–28 desktop; touch targets ≥44×44 (primary Cast 56–64); safe-area insets on all fixed phone chrome.
- **Radius:** 2px stamps/tags; 4px chips/form inputs; 8px buttons/cards (kami default); 12px paper sheets/featured; 16px top corners of bottom sheets; circles only for the Tide Dial and 56–64px Cast button. No pill cards, no 24px+ rounded panels.
- **Elevation (kami three levels):** Flat (no shadow/border for body copy); Ring (`0 0 0 1px var(--paper-edge)` on paper, `0 0 0 1px var(--night-rule)` on HUD); Whisper (`0 4px 24px rgba(20,20,19,.06)` only hovered almanac cards). Paper sheet over canvas: `1px solid #D8D0BD` + `0 8px 24px rgba(0,0,0,.32)`. **No** blur/glass/glow/neumorphism/multi-layer shadows; HUD uses flat fills + hairlines only.
- **Texture:** optional inline SVG `feTurbulence` grain at 4–6% multiply, `pointer-events:none`, only behind paper content; never on text, never on HUD, never over canvas art.

### 4.4 Component style

| Component | Specification |
|---|---|
| **Buttons** | Primary: `--sea-ink` fill `#1B365D`, foam label, 8px radius, 44–48px height, Public Sans 600 15px; pressed `--sea-ink-active` or translateY(1px); hover whisper ring only. Secondary: `--paper-sand`/manila fill + 1px `--paper-edge`, ink label. Ghost/text: sea-ink underline. HUD button: `--night-raised` fill, 1px `--night-rule`, foam label; active = `--night-panel` + `--hud-brass` 1px ring. Focus: 2px offset ring, `--sea-ink` on paper / `--hud-sea` on dark. Disabled: 40% opacity, no shadow, `aria-disabled`. HUD **CAST**: 64px circular or 64×64, `--night-panel` fill, 2px `--hud-brass` edge, foam uppercase label, pressed scale .97 + 10ms haptic; fixed bottom-right thumb zone on phone. No gradients, no glow. |
| **Cards / paper sheets** | Almanac sheet = `--paper` sheet on `--scrim`; inner cards `--paper-ivory`, 1px `--paper-edge`, 8px radius, 16–24px padding; ledger rows separated by `--paper-edge` hairlines, alternating header band `--paper-manila`; top metadata strip `FORM T-9 · BUREAU OF TITANOLOGY · REF 04/09` in IBM Plex Mono 11px uppercase. No colored left-border cards. |
| **Stamps** | `--stamp-red` 2px double-ring seal, uppercase IBM Plex Mono 700 or Fraunces 700 at 11–13px, rotation −3°..+2°, optional grain mask; one primary stamp per sheet (FILED / TAGGED / SETTLED) + small tier pip; one-shot 180ms settle. Never sole carrier of meaning (include text/icon); max 2 red stamps visible. |
| **Tide Dial** | SVG/canvas instrument: 60 ticks (1 per second; major every 5, labels every 10), `--brass` major ticks on paper / `--hud-brass` on night, `--ink-meta`/`--foam-muted` minor; progress arc `--sea-ink` / `--hud-sea`; hand `--stamp-red` / `--hud-stamp`; center countdown IBM Plex Mono 600 tabular (`0:37`); paper face on almanac sheets, `--night-raised` face in HUD. No glow/bevel/gradient; 44px minimum controls; `role="timer"`, announce thresholds (30/10/5 s), not every second. |
| **Tabs** | Paper: ledger index tabs, `--paper-manila` fill, active 2px `--sea-ink` top rule + ivory body (not pill). HUD bottom bar: 56px + safe area, `--night` fill, 1px top rule, 4 icon+label items + center Cast; active `--foam` icon + 2px `--hud-brass` top indicator, inactive `--foam-muted` (6.24:1). Labels 11–12px. |
| **Bottom sheets / modals** | Phone bottom sheet: `--paper` (almanac) or `--night-raised` (instrument) surface, top radius 16px, 36×4 grabber (`--ink-meta`/`--foam-muted`), max 85dvh, sticky header, 44px close, scroll inside; desktop: docked side sheet 400–440px or centered 720px almanac modal. `--scrim` backdrop, no blur. Enter 240ms `cubic-bezier(.2,0,0,1)` translateY, exit 180ms; drag dismiss at 30% travel or 0.4 px/ms velocity; focus trap, Esc closes, restore focus. |
| **Toasts / dispatches** | "Radio dispatch" strip: top-center desktop / above bottom nav phone; `--night-raised` + 1px rule + 3px square tick (`--hud-sea` info, `--hud-brass` tide, `--hud-stamp` urgent); kicker `DISPATCH · 04:12` IBM Plex Mono 11px uppercase, body 14px Public Sans foam; auto-dismiss 4–5s, urgent/errors persist with close, `aria-live="polite"` (assertive only for tide-cutoff/error); max 2 stacked; fade+4px slide 200ms; no glow/emoji. |
| **Inputs / chips** | Inputs: manila field or 1px bottom rule, 16px Public Sans (no iOS zoom), 44px min, label above; error text `--stamp-red` + icon. Chips: 4px radius, solid `--tag-bg` or `--paper-manila`; selected `--sea-ink` fill/foam label; no pills. |

### 4.5 Iconography, motion, sound & haptics

- **Icons:** hand-tuned monoline SVG, 1.75px stroke on 24px grid, `currentColor`; nautical/bureau set: tide-dial ticks, brass compass, atoll chart crosshair, sounding depth marks, ledger/folio stamp, rod-and-hook, launch hull, radio mast, bell buoy, regulation bell. 44px hit wrappers; tiers as stamped numbered medallions / brass pips, never glossy 3D. No emoji, no filled-gradient icons, no generic sparkle/rocket/lightning.
- **Motion:** motion only for state/time/spatial change (the tide is the one sanctioned loop). Press 100ms; state confirm 150ms; sheets/popovers/toasts 180–240ms; Tide Dial linear 1 Hz; canvas tide jump / hotspot move / Titan surface 400–500ms; standard `cubic-bezier(.2,0,0,1)`, exits accelerate `cubic-bezier(.4,0,1,1)`; springs only for drag/snap (damping 0.8–0.85) and reel tension; enter from `.96`/opacity, never `scale(0)`; interruptible transitions; one-shot reward stamps; no ambient decorative loops, no parallax, no flash >3/s (WCAG 2.3.1). `prefers-reduced-motion: reduce` strips translate/scale/parallax/sweep, keeps opacity/color crossfades, steps the dial, pauses canvas motion where non-essential. Pause timers when tab hidden.
- **Sound:** off/on toggle in HUD, remembered per session; synthesize dry, low-gain cues (WebAudio or tiny local audio): paper/brass tick, ratchet during reel, stamp thump on filing, two-tone radio chirp for dispatch, low foghorn at tide jump; each ≤250ms, no music loop, no reward fanfare spam; never required for comprehension (captions/toasts carry all info).
- **Haptics (where supported; graceful no-op otherwise):** `navigator.vibrate(10)` tap/cast, 20ms hook-set/bite, `[15,40,25]` tide jump / Titan surface, 30ms stamp filed; none on every dial tick; respect mute/reduced-motion settings where exposed.

### 4.6 Do / Don't — in-world HUD vs almanac sheets

| Dimension | In-world HUD (over live canvas, both viewports) | Almanac sheets (Tidebook, Captain's Log, Quartermaster, results) |
|---|---|---|
| Surface | `--night`/`--night-raised`, flat 1px `--night-rule`; ≤35–40% of phone viewport, keep canvas focal hotspot clear; edges/thumb anchors | `--paper` sheet over `--scrim`; `--paper-ivory` cards, `--paper-manila` headers/ledger bands; paper grain 4–6% only |
| Type | IBM Plex Mono data + Public Sans labels, 12px min, tabular-nums; no paragraphs over 2 lines; no display serif | Fraunces 600 headings + Public Sans 16px body + Plex Mono refs; form numbers/kickers; readable long-form (max ~68ch) |
| Accent | One accent pair: `--hud-sea` (nav/active) + `--hud-brass` (dial/tier); `--hud-stamp` only for urgent/tide-final; `--hud-kelp` success | `--sea-ink` for actions/links; `--stamp-red` only for seals/urgent; `--brass`/`--amber` as small marks (non-text or large) |
| Shape / depth | Circles only for dial/Cast; 4–8px controls; flat, no shadow, no glass | 8–12px cards/sheets, hairline rules, ring + whisper only; square-ish stamps; no colored left-border cards |
| Motion | Dial linear 1 Hz, 100–150ms control feedback, 400–500ms world beat; nothing loops decoratively | 240ms sheet up / 180ms down, 180ms one-shot stamp, 150–200ms row/tab feedback; drag dismiss |
| Never | Neon/phosphor green, `#0A0A0A`, glow, gradient, blur, dark dashboard widgets, emoji, color-only alerts, tiny 8–10px text, covering the Titan/hotspot | Pure `#fff/#000`, purple/indigo AI accents, pill-shaped cards, giant landing-page display type, fake metrics/lorem ipsum, more than one red stamp |

**Voice in copy:** dry bureau forms and radio dispatches — "By order of the Bureau", "Filed: 04:12", "Tide turns in 0:12", "Form T-9 · Tidebook", "Hotspot moving — Gale Harbor"; warm, wry, never childish or grimdark; all nine atoll names and in-world nouns (Nine Reefs, Tide Warden, Captain's Log, Tidebook, Quartermaster's Table) stay exact.

---

## 5. Exact Open Design repo files to read before writing DESIGN.md / `.open-design.json`

Repo root: `/home/nkz/.open-design-skill/repo` (HEAD `cf58d385`). Also read the workflow file `/home/nkz/.agents/skills/open-design/SKILL.md` (binding schema + authority order) before writing `.open-design.json`.

**Must read — bound design system (kami):**
1. `design-systems/kami/DESIGN.md` — full canonical rules; base for project DESIGN.md.
2. `design-systems/kami/tokens.css` — paste/adapt `:root`; note `--accent-light` dark-contrast defect above.
3. `design-systems/kami/USAGE.md` — package read order and do/avoid contract.
4. `design-systems/kami/manifest.json` — metadata and declared rich files.
5. `design-systems/kami/components.manifest.json` — component inventory before inventing controls.
6. `design-systems/kami/components.html` — exact selectors/states when extending sheet/button/tag components.
7. `design-systems/kami/design-tokens.json` and `design-systems/kami/tailwind-v4.css` — only if using token JSON/Tailwind mapping; otherwise `tokens.css` is canonical.

**Must read — bound skill + its required craft:**
8. `skills/emil-design-eng/SKILL.md` — full body (live interaction, animation decisions, gestures, performance, reduced motion).
9. `craft/animation-discipline.md` — required by emil-design-eng.
10. `craft/accessibility-baseline.md` — required by emil-design-eng (and suggested by kami manifest).
11. `craft/typography.md` — required by emil-design-eng.
12. `craft/anti-ai-slop.md` — required by emil-design-eng (indigo/gradient/emoji/card tells).

**Recommended supplemental craft for this game's surfaces/states:**
13. `craft/state-coverage.md` — five required states for Tidebook, Logbook, market, forms, dial failure/disconnect.
14. `craft/color.md` — accent cap, contrast gates, dark-theme rules (also suggested by kami manifest).
15. `craft/laws-of-ux.md` — two-thumb ergonomics, chunking, 60 s beat, feedback.
16. `craft/typography-hierarchy.md` — optional; sections opt in via `od.craft.requires`, use if defining almanac hierarchy. `craft/typography-hierarchy-editorial.md` only for long-form Logbook/almanac reading surfaces.

**Reference only — do not bind, read for specific borrowings:**
17. `design-systems/atelier-zero/DESIGN.md` — warm paper/coral/mustard material feel, Roman numerals, paper-noise technique; reject its contrast values, giant type, side rails, 130px paddings.
18. `design-systems/hud/DESIGN.md` — overlay clustering, edge anchoring, label+color redundancy; reject phosphor green, 8–10px micro text, no-light-mode rule.
19. `design-systems/wired/DESIGN.md` — 1px/2px rule weights and mono uppercase kickers; reject pure b/w, zero radius, proprietary fonts.
20. `design-systems/warm-editorial/DESIGN.md` — phone padding compression (−33%) and 12–80 scale reference; reject low-contrast muted/terracotta defaults and proprietary GT Sectra/Söhne.
21. `design-templates/gamified-app/SKILL.md` — fallback binding workflow and craft list (`state-coverage`, `animation-discipline`).
22. `design-templates/critique/SKILL.md` — optional post-build 5-dimension review report (`design_system.requires: false`).
23. `docs/design-systems.md` — repo conventions for a project DESIGN.md vs an OD package before authoring the project version; `design-systems/README.md` for catalog structure.

**Not needed:** `skills/apple-hig/SKILL.md`, `skills/design-review/SKILL.md`, `skills/design-md/SKILL.md` (stubs pointing upstream; only metadata), `skills/animate/SKILL.md` (subset of emil-design-eng), all `design-templates/*` seeds other than the gamified-app fallback.
