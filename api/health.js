// api/health.js — quick diagnostics. Auth-gated like every other route.
// → { ok, storage:{credentialsPresent,roundTripOk,durationMs,detail}, ai:{status,intactChains,…}, providers:{ Groq:{key,envVar,test,status,detail}, … },
//     accessCode }
// Each provider reports its exact env var name plus a LIVE minimal test call, so
// three failure modes are all visible in one look:
//   key 'missing'                 → env var absent (or MISSPELLED — the name it
//                                    should have is shown, e.g. GOOGLE_AI_KEY)
//   key 'configured', test 'ok'   → reachable and answering
//   key 'configured', test 'failed', status 401/402/429 → present but broken
//                                    (unfunded / invalid / rate-limited)
// Pass ?deep=0 to skip the live calls and report key presence only (fast).
import { requireAuth, storageRoundTrip } from './_lib.js';
import { providerKeyStatus, testAllProviders, JOB_ORDER, JOB_CAPABILITIES, rollupAI, PROBE_TOKENS } from './_providers.js';

export const config = { maxDuration: 30 };

export default async function handler(req, res) {
  if (!requireAuth(req, res)) return;

  let deep = true;
  try { deep = new URL(req.url, 'http://x').searchParams.get('deep') !== '0'; } catch {}

  // Storage is a REAL round trip (write → read → compare → delete), never env
  // presence. Runs in parallel with the provider probes.
  const [storage, providers] = await Promise.all([
    storageRoundTrip(),
    deep ? testAllProviders() : providerKeyStatus(),
  ]);
  // The rollup is DERIVED from every provider's result — it used to be Claude's
  // status alone, so it read "configured/ok" while Groq and Gemini both failed.
  const ai = rollupAI(providers, JOB_ORDER);
  return res.status(200).json({
    // Top-level ok is earned: storage round-trips AND no job chain is broken.
    ok: storage?.roundTripOk === true && ai.status !== 'failed',
    // { credentialsPresent, roundTripOk, durationMs, detail }
    storage,
    // { status: ok|degraded|failed, intactChains, brokenChains, failedProviders,
    //   notConfigured, chains:{ job:{ intact, answeredBy, fallsPast, costFlag? } } }
    ai,
    providers,
    probe: deep ? { tokens: PROBE_TOKENS, note: 'sized like the smallest real call; an 8-token probe falsely failed reasoning models' } : 'skipped (?deep=0)',
    // Routing per job, surfaced so the cascade order is visible not buried.
    jobOrder: JOB_ORDER,
    jobCapabilities: JOB_CAPABILITIES,
    accessCode: process.env.ACCESS_CODE ? 'configured' : 'missing',
    time: new Date().toISOString(),
  });
}
