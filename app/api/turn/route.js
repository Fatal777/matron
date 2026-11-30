import { keySet, spent, understand, BUDGET } from "../../../lib/model.js";

export const maxDuration = 30;
const MAX_AUDIO = 4_000_000; // base64 chars, about 90 seconds of 16 kHz mono

export async function POST(req) {
  if (!keySet()) return Response.json({ error: "key_not_set" }, { status: 503 });
  let body;
  try { body = await req.json(); } catch { return Response.json({ error: "bad_request" }, { status: 400 }); }
  const { audio, context } = body ?? {};
  if (typeof audio !== "string" || !audio.length || audio.length > MAX_AUDIO) {
    return Response.json({ error: "bad_request" }, { status: 400 });
  }
  if ((await spent()) >= BUDGET) return Response.json({ error: "budget" }, { status: 402 });
  const result = await understand(audio, context ?? {});
  if (result.error) return Response.json(result, { status: result.error === "budget" ? 402 : 502 });
  return Response.json(result);
}
