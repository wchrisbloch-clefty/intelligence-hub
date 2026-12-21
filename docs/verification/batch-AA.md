# Batch AA — verification

Branch `claude/epic-euler-3phe1f`. Everything below is reproducible:
`node scripts/health-fixtures.mjs`, `node scripts/protocol-fixtures.mjs`,
`npm run build && node scripts/aa-screens.mjs`, `npm run audit:responsive`.

## AA-0 — /api/health honesty

| Item | Status |
|---|---|
| 0a storage `roundTripOk` | **WAITS on the production redeploy.** The newest production deployment predates the new `SUPABASE_SERVICE_ROLE_KEY` (account-wide deploy quota). As of 21 Dec, `public.kv` holds zero writes from the app since the 25 Nov migration (the only post-migration rows are `aether_ground_*`, written by the ground-book Edge Function). Upstash stays until this passes. |
| 0b rollup | `rollupAI()` derives `ok/degraded/failed` from every provider. Replaying the 21 Dec payload yields `degraded`, failed = Groq + Gemini, not configured = Grok + Perplexity, every chain intact, and a `costFlag` on fast/web/contrast/default (all land on Claude). |
| 0c Groq/Gemini 200-empty | **Root cause: the probe.** An 8-token `"ping"` → reasoning models (gpt-oss-120b, gemini-3.6-flash) spend the budget on hidden reasoning → HTTP 200, empty content, `finish_reason: length`. Not retired models (both IDs are live per the registry and the symptom matches the documented failure), and not a parser dropping an error payload. Probe → 300 tokens; empty 200s now report finish reason + usage + raw body (`emptyDetail`); Groq gpt-oss sends `reasoning_effort: 'low'`. The verbatim production body arrives on the first health call after redeploy. |
| 0d web chain | `job:'web'` never retrieved — no provider in its chain gets a search tool. Fixed callers: BookClub post-cutoff thesis, BookClub TOC web batch, TEDHub. Blue Ocean signals already sent `searchEnabled`. Pre-AA web TOCs swept on load; `studyGuide` v11 marks guides/dives stale. Adding a Grok/Perplexity key alone changes nothing — they're in no chain. |

## AA-1 — the learning protocol

- **Phase 2 landed on all four ungrounded surfaces** — LearningCenter (topic + reading sessions, via the gate), QuizCenter (every quiz, no gate — the quiz is the test), ResearchHub (threads, via the gate), LearningLadder (via the gate). All use `groundSubject` (`searchEnabled`), NOT FOUND → `[inferred]`.
- **Phase 4:** `DEPTH_SECTIONS` is the single section skeleton. `utils.depthProtocol()` no longer lists sections (its expert "SOURCES / CONFIDENCE" list moved into `DEPTH_SECTIONS` as `consensus`). Surfaces with no depth control (TED, Podcast, Quiz) carry the tier rule only — the skeleton's `surface` row. DeepDive's industry scaffold is content structure, not epistemic sections, and is unchanged.
- **Pretest changes depth:** same subject, 3/3 → *Expert*, 0/3 → *Standard* (`aa-gate-assess-right/wrong-1280-light.png`).
- **QuizCenter on a bare topic:** grounding attempted, tier shown (`aa-quiz-grounded-*`), thin case honest (`aa-quiz-thin-*`).
- **Phase 6 + the loop:** `protocol-fixtures.mjs` — attempt → SM-2 by performance (miss due now), graph confidence from the attempt (5/10), an exposure log afterwards leaves it unchanged, second-visit ASSESS reports the record; a later recall clears a miss.
- **Phase 7:** `aa-home-due-*` (seeded deck: 2 due).

## AA2 — ReadAloud

Screenshots `aa-readaloud-{390,1280}-{light,dark}.png`, inline test `aa-retrieval-*`.

**iPad Safari check (≈1 minute):**
1. Open the app → **Learn** → **Academy** → *Never Split the Difference* → **Open** → tap **L1**.
2. Under the level title, tap **Listen**. It should start speaking "Tactical empathy…" within a second and the bar reads **READING · Introduction**.
   - Silent? Flip the iPad's side switch / Control Center silent mode off — iOS mutes speech in silent mode.
3. Tap **⏭** (next section) — the bar should change section name and speech jumps.
4. Tap **Pause**, leave the page, come back → the button reads **Resume** and **Paused at <section>**; tap it and it continues from there.
5. If a **Voice** dropdown shows, pick a different voice and tap Listen again.
