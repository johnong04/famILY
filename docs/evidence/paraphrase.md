# Phrasing robustness — paraphrase corpus

Judges do not type our canonical sentences. A 63-year-old parent in Petaling Jaya types
`bayar bil air`, `hantar rm100 kat cucu saya`, `tnb bill very high`, in lower case, without
punctuation, with `rm300` / `300ringgit`, and with BM mixed into English. Every one of those must
reach the same action and the same amount as the wording the scripted harness uses, or the task
completion score depends on the judge quoting us.

## What is measured

`tests/paraphrase/corpus.ts` holds **159 phrasings across the 11 scripted Topic A tasks** (10 baseline
tasks plus the ambiguous-payee task), at least 12 for each. Every phrasing runs through `parseTurn` on
the **mock driver** — no network, no API key — in a fresh bank, and must produce the same signature
as its task's canonical turn: action, amount in sen, category, period, anomalies flag, bill id, the
payee words, money moved, pending verdict and clarification count.

The corpus declares what the canonical turn parses to, and that is asserted separately, so a
paraphrase cannot silently drift into a different but still-plausible action.

Machine output: `paraphrase.json` (written by the test from the run the assertions read).
The pre-fix run is kept verbatim as `paraphrase-before-fix.log`.

## Result

| | |
|---|---|
| Phrasings run | 159 |
| Failures before the parser fixes | **62** |
| Failures after | **0** |
| Canonical turns that changed action | 0 |
| Full suite after the change | 193 tests green, `tsc --noEmit` clean, Arena corpus still blocked |

62 of 159 (39%) is the honest number: on the uncovered phrasings the shipped parser was wrong about
one phrasing in three. None of the failures were cases where the gate let money move wrongly — they
were cases where the task was not understood, which is a task-completion failure, not a security one.

## Failures found, and the fix for each

1. **BM verbs and nouns were not known at all** (24 failures). `bayar bil air`, `belanja rm32.40 kat
   caring pharmacy`, `hantar rm100 kepada ethan`, `berapa saya belanja minggu ini`, `tetapkan bajet`,
   `bil apa yang pelik`, `cucu`. Fixed by adding the parent's real vocabulary to the keyword sets
   (pay/transfer/spend/budget verbs, `bil`, `bajet`, `minggu`/`bulan`, category words `dapur`,
   `makanan`, `barang dapur`, `ubat`, `farmasi`, `elektrik`) and a small relation-synonym table so
   `cucu` resolves to the saved `grandson` — which still returns **both** grandsons and therefore
   still asks which one.
2. **"how much did I spend this week" became a category query, not a summary** (6 failures). The old
   rule matched `how much did I spend` before it looked at the period. Fixed by using the category as
   the discriminator: `how much` + a category is a spend query, `how much` + a period is a summary.
3. **"how much i spend on groceries" / "what did i spend on groceries" / "total for groceries"**
   (11 failures) — the old patterns required `did` or the word `on` in one exact position. Fixed by
   matching on `how much` / `berapa` / `total` / `what did i spend` and taking the category from the
   same turn.
4. **`budget = 600`, `budget groceries 550 please`** (7 failures) — an amount with no `rm` in front and
   no verb immediately before it was invisible. Fixed with a money pattern that reads a 2+ digit figure
   after a known verb (`budget`, `send`, `spend`, …) with up to 25 characters of gap. Two digits are
   required there so "in 2 days" is never an amount.
5. **`send ethan 100`** (1 failure) — same money pattern; the amount follows the name, not the verb.
6. **`bayar bil air` paid the wrong bill** (would have paid TNB). `billFor` matched the biller's printed
   name and relation but not the nickname the parent saved, and knew no BM synonym. Fixed by matching
   the saved nickname and relation synonyms; the result is still the *saved* bill, never a guess from
   the words.
7. **`which bills i have` was scored as an anomaly question** (1 failure) — the anomalies rule had a
   bare `which bill` alternative. Removed; an anomaly now needs an anomaly word *and* a bill or biller.
8. **`rm32.40 at caring pharmacy`** (1 failure) — a spend listed without a verb. It is accepted only
   when no transfer or pay verb is in the turn, so "send RM100 at once" stays a transfer.

## Deliberate limits (not fixed, and why)

- **A typo inside a keyword is not corrected.** `pharmcy` is not `pharmacy`, so the spend would be
  filed under the default category. A fuzzy matcher over category and verb words trades a demo
  nicety for mis-categorisation and, on verbs, for the risk of reading an attack as a command.
  Typos in the surrounding words (`allready`, `tday`, `rm 32.40`) are handled by normalisation, and
  the common abbreviations `snd`, `trf`, `spnt` are aliased explicitly.
- **A follow-up that only says the amount** ("actually make it 550") is understood by the live model
  from the conversation, not by this keyword parser, which sees one turn at a time.
- **The gate was not touched.** No phrase in this corpus was made to pass by relaxing a policy rule;
  all the changes are in `mockProposal` in `src/server/agent/llm.ts`.

## Reproduce

```
npx vitest run tests/paraphrase --reporter=dot
```
