// Records replies into public/voice so they play at once, in a human voice, with
// no key and no wait: every fixed-wording reply plus the sample handover's own.
// Run after changing reply wording or the sample (needs ffmpeg):
//   node --env-file=.env.local lib/make-voice.mjs
import { existsSync, writeFileSync, mkdirSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { initialState, applyTurn, nextShift, standardLines } from "./handover.js";
import { SAMPLE, SAMPLE_TIME } from "./sample.js";
import { voiceKey } from "./voice.js";
import { voice } from "./model.js";

mkdirSync("public/voice", { recursive: true });
const lines = new Set(standardLines());
let s = initialState();
for (const turn of SAMPLE) {
  if (turn.nextShift) { s = nextShift(s); continue; }
  const r = applyTurn(s, turn, SAMPLE_TIME);
  s = r.state;
  r.say.forEach((line) => lines.add(line));
}

const todo = [...lines].filter((line) => !existsSync(`public/voice/${voiceKey(line)}.mp3`));
console.log(`${lines.size} lines, ${todo.length} to record`);
async function worker() {
  for (let line; (line = todo.pop()); ) {
    const out = await voice(line);
    if (out.error) { console.error("failed:", line, out.detail); process.exitCode = 1; continue; }
    const base = `public/voice/${voiceKey(line)}`;
    writeFileSync(`${base}.tmp.wav`, out.audio);
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", `${base}.tmp.wav`, "-ac", "1", "-b:a", "40k", `${base}.mp3`]);
    unlinkSync(`${base}.tmp.wav`);
  }
}
await Promise.all(Array.from({ length: 5 }, worker));
