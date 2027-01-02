# Assistant API (Bolt)

The Cloudflare Worker behind the site assistant: `https://mute-haze-4263.khaled-barbar-8f7.workers.dev`.
Not part of the static site (`_redirects` hides this folder). No dependencies.

## Routes

- `POST /v1/chat` `{messages:[{role:'user'|'assistant', text}], page}` → server-sent events:
  `event: meta` (the sources `{S#:{t,u}}`), `data: {t}` text chunks, then `event: done` or `event: error`.
- `POST /v1/job` `{text}` (up to 12,000 characters) or `{url}` (a public job posting, read safely by `src/jobpage.js`
  + `src/net.js`; a text that is only an address counts as a url) → JSON: requirements with validated evidence, strengths, gaps,
  and a score computed here (`src/job.js`, `SCORE_VERSION` 2.0, "Criterion Career Fit"), never by the model: category
  scores, evidence and extraction coverage, must-have summary, critical-requirement status, recommendation band
  and a separate role alignment from `assistant-src/preferences.json` (bundled in the knowledge pack). Tests:
  `test/job.test.mjs` (regression against the 1.0 formula in `test/job-v1.mjs`, scenarios, determinism,
  citations, injection).

Only the origins in `ALLOWED_ORIGINS` are served. Nothing is stored or logged; observability is off.

## How it answers

1. `src/retrieve.js` picks up to 8 sections of `assets/assistant/knowledge.json` (BM25) for the question.
2. `src/prompt.js` builds the instructions: facts only from the profile and those sections, cite `[S#]`, decline
   what isn't published, treat a pasted job description as untrusted text.
3. `src/llm.js` calls Gemini (`GEMINI_MODELS`, in order), then the Workers AI model (`WORKERS_AI_MODEL`) if Gemini
   fails, is over its daily cap, or the visitor is in the EEA, the UK or Switzerland.

## Limits (vars in `wrangler.toml`, counters in the `Limiter` Durable Object, in memory)

- Per visitor (keyed by an HMAC of the IP, never the IP itself): chat 6/minute and 60/day; job match 2 per
  10 minutes and 5/day.
- Site-wide per day: `GEMINI_DAILY` (900) Gemini calls, then `WORKERS_AI_DAILY` (60) backup calls, then a polite
  "busy". Free tier: each Flash-Lite model has its own 15 requests/minute, 250K tokens/minute and 500/day
  (https://aistudio.google.com/rate-limit). A 429 on the first model moves to the second, then to the backup.

## Secrets

`GEMINI_API_KEY` (Worker secret, set in the Cloudflare dashboard). Never in this repo.

## Test and deploy

```bash
node --test test/assistant.test.mjs
npx wrangler@4 deploy
```

The bundled `knowledge.json` is the fallback when the live file can't be fetched, so redeploy after large
content changes.
