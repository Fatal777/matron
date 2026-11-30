import { keySet, spent, voice, BUDGET } from "../../../lib/model.js";

export const runtime = "nodejs";

/** Text of one app reply in, spoken audio out. */
export async function POST(request) {
  if (!keySet()) return Response.json({ error: "key_not_set" }, { status: 503 });
  const { text } = await request.json().catch(() => ({}));
  if (typeof text !== "string" || !text.trim() || text.length > 1200) return Response.json({ error: "bad_text" }, { status: 400 });
  if (spent() >= BUDGET) return Response.json({ error: "budget" }, { status: 402 });
  const out = await voice(text);
  if (out.error) return Response.json(out, { status: 502 });
  return new Response(out.audio, { headers: { "Content-Type": out.type, "Cache-Control": "no-store" } });
}
