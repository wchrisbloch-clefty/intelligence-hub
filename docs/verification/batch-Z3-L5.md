# Batch Z-3 — K1 attempt + L5 (a/b/c)

## K1 — what ran, what's blocked

**Blocked:** generating the three guides. The preview is behind `ACCESS_CODE` + Vercel
deployment protection (not worked around), and the Vercel AI Gateway rejected this
connection's credential (401, nothing billed).

**Verified from the prompt side** (the app's own `buildGuidePrompt` /
`guidePersonalSection` / `SYSTEM_LEARNING` / `typeTOC`, imported from source, with the
cached catalog TOCs as grounding, lens Both, depth deep):
- `guidePersonalSection` returns **0 characters** for all three — DOMAIN_PACKS is off, so
  no "Where this touches your work" instruction can reach the model.
- SUBJECT_FIDELITY (no finance/investing/real-estate/BD/passive-income translation)
  appears in BOTH the system and user prompt, plus the lens clause and the Applied
  Scenarios rule repeat it.
- Excellence's prompt walks Ch. 1–19 only, grouped by Part; intro/conclusion/appendices
  are labelled "context only, not a chapter".
- Whether the MODEL obeys is still untested — that needs a real generation.

Found in passing: `SYSTEM_LEARNING`'s bookshelf lists "Winning (Welch)"; CB's library
has Tim Grover's. Static prompt text, not changed here.

## L5a — the miss was discovery, not the article guard

The 245 guard already dropped leading articles on both sides (since v8). The web
search never surfaced Schlow's record — it returned other books' "similar items"
pages, Aspen GroupedWork and OverDrive pages. Fixes (ground-book v10–v12):
- **Direct catalog search** of OCLC-fed VuFind OPACs (Schlow, Free Library, TAMU) at
  their public `/Search/Results` page, staff views fetched directly (free).
- **One HTML MARC parser** for VuFind and Aspen.
- **245 nonfiling indicator** (`ind2`) used where present — Schlow's
  "The laws of human nature" has ind2 = 4; article stripping is only the fallback.

| Book | Result | Why |
|---|---|---|
| Laws of Human Nature | **resolved — 18 chapters** (Schlow, `vufind-direct`) | direct search found record 485647 |
| Coffee Bean | exists, no contents | catalog record (WYLD) has no 505; Wiley pages rejected (see below) |
| Power of Positive Leadership | exists, no contents | catalog record has no 505; Wiley page is the *Revised & Updated* edition — rejected as a different title |
| Winning (Grover) | exists, no contents | Schlow: one record is a different book, one has no 505; S&S page has no chapter list |
| Transfluence | exists, no contents | no catalog record; publisher (Post Hill Press) not in the domain map |

**Found while running it — a false positive, fixed before it could be served:** the
first Coffee Bean re-run "resolved" to 24 lines of wiley.com purchase-page furniture
(£11.99, Hardcover, 978-1-119-…) from *The Coffee Bean for Kids*. The cached row was
deleted immediately. Publisher pages must now BE the book (H1/metadata title matched by
identity, like a 245), and the furniture filter covers prices, hyphenated ISBNs, format
words, bare months and purchase prompts. No other cached result came from that path.

## L5b — two-unit floor

`usableEntries()`: ≥3 chapters, or **exactly two clean part/chapter units** (typed
front/back matter allowed around them). First implementation required two entries in
total and rejected the real Man's Search record live (Foreword · Preface · 2 units ·
Postscript 1984 · Afterword); corrected to count units. Applied in ground-book, the
client retrieval chain, BookClub's server-TOC effect, `chaptersOf` and the guide's
`hasTOC`. Rejected still: 1 unit, unclean units, parts-only (Tools of Titans).

**Man's Search for Meaning — resolved:** Schlow, front 2 · chapters 2 · back 2.

## L5c — CoachAI rendered

Mounted in the real app shell behind a temporary `devcoach` mode (reverted, never
committed; `App.jsx` byte-identical after), `/api/chat` stubbed, empty + conversation
states at 390 / 1280 × light / dark. All 13 visible buttons ≥44px; send button 14.6:1
(light) / 8.5:1 (dark); no overflow; no console errors. Screenshots: `z3-coach-*.png`.

Spend: 6 lookups on 2026-11-30, 2 on 2026-12-01 — under the 40/day cap.
