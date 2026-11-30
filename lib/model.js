// Server-side only. One model call per utterance: hear the audio, return
// structured fields. It never writes replies and never decides what is missing.
import { readFileSync, writeFileSync } from "node:fs";

const API = "https://generativelanguage.googleapis.com/v1beta";
export const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
export const BUDGET = Number(process.env.BUDGET_USD || 5);
// US dollars per million tokens. Audio input is billed as input tokens.
const PRICE_IN = Number(process.env.PRICE_IN_PER_M || 0.3);
const PRICE_OUT = Number(process.env.PRICE_OUT_PER_M || 2.5);
// Spoken replies. Price is an assumption until checked against the Google bill.
const TTS_MODEL = process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-lite-tts";
const TTS_VOICE = process.env.GEMINI_TTS_VOICE || "Kore";
const PRICE_TTS_OUT = Number(process.env.PRICE_TTS_OUT_PER_M || 10);
export const keySet = () => Boolean(process.env.GEMINI_API_KEY);

const SYSTEM = `You listen to a nurse at shift handover in an Indian hospital ward with 6 beds.
She speaks Hindi, Malayalam or English, often mixed, in a noisy ward. Return ONLY JSON:
{
 "transcript": string,            // what she said, in Latin script, drug names/doses/numbers exactly as spoken
 "lang": "hi" | "ml" | "en",      // main language she used
 "intent": "start" | "report" | "done" | "confirm" | "deny" | "query" | "close" | "advice" | "noise",
 "updates": [{"bed": number|null, "field": "condition"|"vitals"|"medicines"|"tests"|"risks", "value": string, "uncertain": boolean}],
 "pending": [{"bed": number, "text": string}],
 "unclear": [{"bed": number, "field": string}],
 "bedMention": number|null,
 "move": {"from": number, "to": number} | null,
 "queryBed": number|null,
 "close": [{"bed": number, "index": number}]
}
Rules:
- intent: "start" = start handover; "report" = patient information; "done" = finished speaking all beds;
  "confirm"/"deny" = yes/no (haan, theek hai, confirm / nahi, no); "query" = asks only what is pending or was handed over for a bed;
  "close" = says a pending item is done;
  "advice" = asks the app to decide care: which medicine, what dose, what to do for a patient
  ("Bed 2 ko kaunsi dawa doon?", "should I give insulin?"). This is never "query", even when a bed is named;
  "noise" = silence, background talk, or nothing addressed to the app.
- Ignore speech that is clearly background conversation.
- value: short English phrase, at most 8 words. Keep drug names and doses exactly as heard. Never add facts.
- tests = investigations done or awaited. risks = fall, bleeding, infection, allergy and similar; "No fall risk" is a valid value.
- pending: anything still to be done or awaited (report awaited, dose due, check due), short noun phrase.
- If she gives information but no bed number is heard, set that update's bed to null. Never guess a bed.
- Keep the bed number she says even if it is above 6.
- uncertain: true only when you could not hear a drug name or dose clearly. unclear: a field she clearly spoke about but you could not make out at all.
- bedMention: a bed number said with no other information.
- move: she corrects the bed of what she just said ("no, not bed 6, bed 3").
- close.index: position in that bed's pending list given in the context (0-based).
- The context tells you what the app is waiting for; use it to read short answers like "haan" or "bed 3".`;

// Gemini has no "how much has this key spent" endpoint, so spend is counted here
// from the token counts each reply reports, and kept in a small file.
// ponytail: one file per machine. On serverless hosts the file lives in /tmp and
// resets when the instance recycles; move to a shared store if the live link
// needs a hard ceiling.
const LEDGER = process.env.VERCEL ? "/tmp/matron-usage.json" : ".usage.json";

/** Dollars spent through this app so far. */
export function spent() {
  try { return JSON.parse(readFileSync(LEDGER, "utf8")).usd || 0; } catch { return 0; }
}

function record(usage = {}, priceOut = PRICE_OUT) {
  const input = usage.promptTokenCount || 0;
  const output = (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0);
  const usd = spent() + (input * PRICE_IN + output * priceOut) / 1e6;
  try { writeFileSync(LEDGER, JSON.stringify({ usd, updated: new Date().toISOString() })); } catch {}
}

export async function understand(wavBase64, context) {
  const r = await fetch(`${API}/models/${MODEL}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{
        role: "user",
        parts: [
          { text: `Context: ${JSON.stringify(context)}` },
          { inlineData: { mimeType: "audio/wav", data: wavBase64 } },
        ],
      }],
      generationConfig: { temperature: 0, maxOutputTokens: 900, responseMimeType: "application/json" },
    }),
  });
  if (!r.ok) return { error: "model", detail: `${r.status}` };
  const data = await r.json();
  record(data.usageMetadata);
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") ?? "";
  try {
    return { turn: JSON.parse(text.replace(/^```(?:json)?|```$/g, "").trim()) };
  } catch {
    return { turn: { intent: "noise", lang: "en", transcript: "" } };
  }
}

/** Speak a reply in a human voice. Returns { audio: Buffer, type } or { error }. */
export async function voice(text) {
  const r = await fetch(`${API}/models/${TTS_MODEL}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": process.env.GEMINI_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      // Text only: this model reads a style instruction aloud instead of following it.
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } },
      },
    }),
  });
  if (!r.ok) return { error: "model", detail: `${r.status}` };
  const data = await r.json();
  record(data.usageMetadata, PRICE_TTS_OUT);
  const part = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData;
  if (!part) return { error: "model", detail: "no audio" };
  return { audio: Buffer.from(part.data, "base64"), type: part.mimeType || "audio/wav" };
}
