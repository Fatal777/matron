# Matron

Voice-first shift handover for nurses in Indian hospital wards.

The outgoing nurse speaks the handover in her own mix of Hindi, Malayalam and
English. Matron fills a note for each bed, then says aloud what she left out.
Pending items stay on the bed for the next shift, who can ask by voice,
"Bed 6 ka kya pending hai?"

Live: https://matron-ten.vercel.app · Pitch deck: `docs/matron-deck.pdf`

## Run

```
docker compose up
```

Open http://localhost:3000. No `.env` file and no keys are needed to start.

- Without a key: the ward board opens and **Play sample** runs the whole flow
  from a scripted Hinglish handover, in a recorded human voice. The mic shows
  "key not set".
- With a key: copy `.env.example` to `.env`, add a Gemini API key, restart.
  Tap the mic once and speak; the board fills phrase by phrase.

## How it works

| Part | Where | Notes |
|---|---|---|
| Hearing and field filling | `lib/model.js` | One model call per utterance, audio in, JSON out |
| Gaps, refusals, replies | `lib/handover.js` | Plain code. The model never decides what is missing |
| Listening and speaking | `lib/voice.js` | Cuts speech into phrases at each pause; plays recorded replies from `public/voice` |
| Recorded replies | `lib/make-voice.mjs` | Records every fixed-wording reply once, so replies need no key and no wait |
| Ward board | `app/page.js` | One screen: bed tabs, one bed in full, the mic. Data stays in the browser |
| Sample handover | `lib/sample.js` | Runs through the same logic as live speech |

Check the logic: `npm test`

## Limits

- A prototype with invented patients. Not for clinical use.
- Replies are spoken in English or Hinglish. Malayalam speech is understood but answered in English.
- Live voice stops when the app has counted about `BUDGET_USD` (default 5) of model spend, estimated from the token counts each reply reports.
