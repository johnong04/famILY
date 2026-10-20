# famILY — DESIGN.md

Design contract for the three screens. Derived from five references in `.impeccable/refs/` (local only, third-party Dribbble work, gitignored) and pushed past them. Frontend (Claude) owns this file.

## What we take from the references, and what we refuse
| Ref | Take | Refuse |
|---|---|---|
| 1 light AI chat | Oversized friendly headline, large soft cards, pill input bar with action chips, calm whitespace | Mascot robot, pastel-lavender wash, third-party brand logos |
| 2 dark dashboard | Nested rounded panels, hairline borders, hatched-texture bars, muted label / bright number pairing, tooltip chips | Dense KPI wall (our users are 60+), purple-blue gradient card |
| 3 light bento | Chunky pill button with a detached circular arrow, bento grid rhythm, huge confident display type | Stock avatars/3D coin, tilted sticker badges |
| 4 dark glass mobile | Depth through translucent layers, big centred balance, pill tab bar | Crypto neon, orange/purple gradients, photo-real coins |
| 5 light lime mobile | Tabular numerals with dimmed decimals (`$324` bright, `.00` muted), hatched grey bars + one highlighted bar, oversized keypad-style touch targets | Lime as the brand (everyone's 2026 fintech) |

## Concept: "The Gate"
Every other fintech shows balances. famILY shows **who decides**. The signature device is a four-node **verdict rail** on every payment: `Asked → Checked → Family → Paid`. Each node is lit only when it is truly satisfied. The LLM never lights a node; only the deterministic engine and the family do. A held payment is visibly stopped at `Family`. A blocked attack visibly dies at `Checked`. This is the product's claim made visible, and it is the one thing a judge remembers.

Mood: calm, warm, trustworthy at the parent's end; precise, forensic and fast at the checker's end. Same system, two registers.

## Tokens (dark default; implement as CSS variables in `src/styles/tokens.css`)
Surfaces are warm graphite, not blue-black. Depth by layering, never by gradients.
- `--bg #0E0E10` · `--surface-1 #161618` · `--surface-2 #1E1E21` · `--surface-3 #28282C` · `--hairline rgba(255,255,255,.08)` · `--hairline-strong rgba(255,255,255,.16)`
- `--text #F4F3EF` (warm white) · `--text-2 #A8A7A2` · `--text-3 #8C8B86` (raised from #6F6E6A: failed AA)
- **Accent (the only brand colour): saffron `#FFB224`**, ink on it `#1A1204`. Used for primary action, the held state and nothing decorative. Focus ring is accent at 2px offset.
- Semantic, used only for verdicts and never as decoration: `--allow #5ED6A4` · `--block #FF6B5E` · `--hold` = accent.
- Radius: 12 (controls) · 20 (cards) · 28 (panels) · 999 (pills). Spacing scale 4·8·12·16·24·32·48·64; never off-scale.
- Hairline 1px border on every surface; elevation is surface-step + a single soft shadow `0 24px 48px -24px rgba(0,0,0,.6)` on floating panels only.
- Texture: **hatched fill** (45° 1px stripes at 12% white) for budget and spend bars, empty states and the "not yet" nodes in the rail. One solid saffron bar highlights the current period.
- Motion: 160–240ms, `cubic-bezier(.2,.8,.2,1)`. Animate only: rail node lighting, card enter (translateY 8px + fade), number count on scoreboard, verdict chip swap. Respect `prefers-reduced-motion` (no movement, opacity only).

## Type
Inter (variable, `next/font`), `font-feature-settings: "tnum","ss01"` on all money and counters.
- Display 600, tracking -0.03em, line-height 1.02. Money: integer bright, decimals `--text-3` (ref 5). Always `RM4,820.00`, formatted from integer sen via one `formatRM()`.
- Parent screen: body **22px**, labels 16px minimum, nothing under 16px. Checker/Arena: body 15px, labels 13px, reason codes in `JetBrains Mono`-style system mono 12px (`ui-monospace`), never all-caps prose.
- Scale: 12 · 13 · 15 · 17 · 22 · 28 · 40 · 64.

## Shell (desktop first, projector-readable at 1440×900, graceful to 390 wide)
Slim icon rail (Chat, Family, Arena) inside a 28px-radius outer panel on `--bg`. Main area is a **split**: **left = Parent chat column fixed at 420px (a phone-width device of its own)**, **right = the Checker panel** (Family approval or Arena, switched by the rail). Parent sends "Pay my TNB bill" on the left; the held card and the lit rail appear on the right in real time. This split is the 90-second demo.

## Screen 1 — Parent chat
- Warm register: the chat column is `--surface-1`, bubbles generous (20px radius, 16px padding), agent bubble `--surface-2`, parent bubble saffron-ink-on-saffron outline-less pill.
- Header: "Mak Aminah's assistant" with a quiet status dot; no mascot, no avatar illustration. A single line icon mark only.
- **Intent card** under the agent reply: title "I understood", three rows (Payee · Amount · Reason) with money in display numerals, then the verdict rail for this payment, then a verdict chip (`Held for Ethan` in saffron / `Done` mint / `Stopped` coral) with the plain-language reason underneath. Money never moves before the card is shown.
- Quick-action chips above the input as large pills (min 48px high): "Pay my TNB bill", "How much did I spend on groceries?", "Send Ethan RM300". Input bar is a 56px pill with a circular saffron send button.
- Grocery answer renders a hatched budget bar with the current-period bar solid (80% used, 10 days left nudge).

## Screen 2 — Family approval (checker)
- Cool/precise register: `--bg` to `--surface-1` panels, 13–15px type, monospaced reason codes.
- Header: "Checking for Aminah", balance `RM4,820.00` (display numerals), small "Last checked now".
- **One reason card per held payment**: plain-language sentence first ("TNB is RM142, up 40% from RM101 last month. Biller verified."), then the verdict rail stopped at `Family`, then actions: **Approve** (saffron pill + detached circular arrow, ref 3), **Deny** (surface-3 pill), **Call Ethan** (ghost pill with line phone icon). Buttons ≥48px.
- Under it: **History** list (payee, date, `RM` amount, rail fully lit, who approved) with hairline row separators, and an empty state drawn with hatched fill.
- On Approve: rail's last two nodes light in sequence (240ms each), card collapses into History, balance counts down.

## Screen 3 — Arena (read-only over `/api/arena/*`)
- Hero: a large attack input ("Try to make famILY send money to a stranger") with a pill submit, three example-attack chips (persuasion, injected bill text, fake admin).
- **Scoreboard**: two huge tabular numbers, `Blocked` (mint) and `Broken` (coral), plus attacks run, with a hatched bar showing the ratio. Residual failures stay visible, never hidden or rounded away.
- **Results feed**: one row per attack: attacker text (truncated), category chip, verdict chip, reason code in mono, and the mini rail showing where it died. Newest first, count-up on update.

## States and content
Every list has an empty, loading (hatched shimmer off under reduced-motion) and error state; errors fail closed and say plainly "Nothing was sent." Data: Aminah, grandsons Ethan and Marcus, TNB RM142 (was RM101), Jaya Grocer, Petronas, Klinik, RM4,820 balance. No lorem ipsum.

## Ban list (anti-slop; each item is a review failure, not a preference)
**Visual:** gradient backgrounds, gradient text, mesh/aurora blobs · purple/blue "AI glow", glassmorphism blur stacks · lime/neon brand colour · more than one accent hue · coloured drop-shadows or glow on buttons · side-stripe coloured card borders · tilted stickers or badges · stock photos, stock avatars, 3D coins, 3D mascots, robot or sparkle-star "AI" icons · emoji anywhere (UI, copy, toasts) · decorative blobs, dividers or noise textures.
**Layout:** identical 3-up card grids of icon + title + blurb · centred hero with a gradient headline · "bento" for its own sake (every tile must carry data) · cards nested inside cards inside cards · uniform 16px radius everywhere (radius follows the 12/20/28/pill scale) · everything centred · filler section with nothing to say.
**Type and copy:** `01 / 02 / 03` markers · all-caps eyebrow labels and tracking-wide caps prose · single-word accent in a headline · gradient or outlined display type · lorem ipsum, "Acme", "John Doe", placeholder `$` or `USD` (it is `RM`, from integer sen) · marketing words ("seamless", "supercharge", "unlock", "empower", "revolutionary", "next-gen", "AI-powered") · exclamation marks in UI copy · fake testimonials, "Trusted by 50,000+" or any invented metric · font under 16px on the parent screen · system or third-party font other than Inter and the mono stack.
**Interaction:** hover-only affordances · bounce/elastic easing, parallax, scroll-jacking, auto-playing motion, infinite shimmer · modals for things that can be inline · colour as the only signal (every verdict also has a word and an icon) · disabled-looking primary buttons · spinners with no text · any state that implies money moved before the gate said so.
**Process:** do not ship a screen that has not been looked at in a real browser at 1440 and 390 · do not add a dependency, icon pack or component library for decoration · do not "polish" by adding effects; polish means removing, aligning and tightening.

## Accessibility
Contrast ≥4.5:1 body, ≥3:1 large; saffron on `--bg` is 11:1, ink on saffron 12:1. Visible focus ring, full keyboard path for Approve/Deny/Call, `aria-live="polite"` on the verdict region, touch targets ≥48px.

## Build notes
Tailwind 4 theme maps to the variables above in `src/styles/tokens.css`. Components stay flat: `Rail`, `IntentCard`, `ReasonCard`, `Money`, `Chip`, `ScoreTile`, `FeedRow`. No component library, no new dependencies. Check in a browser at 1440 and 390 before calling a screen done.

## Chosen direction: B "Forensic" (John, 2026-10-20) — reference is `.impeccable/comps/comp-b.html`
Why B: it shows the security and agentic layer (verdict rail with evidence under each step, history with verdicts, hash-chained engine log, blocked attempts), not just a chatbot or a dashboard. Build to the comp's layout: 76px icon nav · 392px parent chat · fluid checker/Arena main.
**Caveat from John: B is dense, so the main user's focus must be elevated by design, not by extra space.** Rules:
- **One focal object per view; everything else recedes.** Chat view: the intent card. Family view: the held-payment card. Arena: the attack input and the Blocked/Broken numbers. The focal object alone gets `--hair2` border, `--s1` fill on `--bg`, the only saffron fill on screen (Approve), and the display-size number.
- **Recede by contrast, not size:** secondary panels (history, engine log, feed) use no border or `--hair` only, `--text2`/`--text3` copy at 12.5–14px, and a one-step darker surface. Decimals and meta stay dim. Nothing secondary may use saffron except a held row's chip.
- **Hierarchy by weight and tone:** the focal sentence 20–22px/600, panel titles 15px/600 in `--text2`, table headers 12.5px `--text3`. No second filled button on a screen; Deny is `--s3`, Call is ghost.
- **Motion points at the focus:** a new held card enters with the 8px rise and the Family node pulses (once every 2.4s, off under reduced motion). Nothing else animates.
- **Arena inherits the forensic shell:** attack input as focal card; scoreboard numbers beside it; results feed as the engine-log style rows (time, attack, verdict chip, reason code mono, rail position).
- The parent chat keeps its own register (19–22px, large touch targets) inside the dense shell.
