// Browser-side voice: listen to the nurse and cut her speech into phrases at
// each pause, and speak the app's replies.

const RATE = 16000;
const FRAME = 2048; // 128 ms at 16 kHz

// Calibration knobs. Wards and tablet microphones differ; tune these on site.
const MIN_LEVEL = 0.012; // quietest level that can count as speech (0 to 1)
const PAUSE_FRAMES = 6; // about 0.8 s of quiet ends a phrase
const VOICE_SHARE = 0.25; // sound under a quarter of her recent loudest is background, not her
const MIN_VOICED = 3; // under about 0.4 s of sound is a cough or a knock, not a phrase
const MAX_FRAMES = 240; // about 30 s: cut a phrase even if she never pauses

/**
 * Open the microphone and call onPhrase(base64 WAV) each time she pauses.
 * Returns { pause, resume, stop }. pause/resume keep the app from hearing itself.
 */
export async function listen(onPhrase) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
  });
  const ctx = new AudioContext({ sampleRate: RATE });
  const src = ctx.createMediaStreamSource(stream);
  // ponytail: ScriptProcessor is deprecated but works everywhere and needs no
  // extra file; move to an AudioWorklet if a browser drops it.
  const node = ctx.createScriptProcessor(FRAME, 1, 1);
  let peak = 0, recent = [], pre = [], buf = [], voiced = 0, quiet = 0, paused = false;

  const flush = () => {
    if (voiced >= MIN_VOICED) onPhrase(wavBase64(buf));
    buf = []; voiced = 0; quiet = 0;
  };
  node.onaudioprocess = (e) => {
    if (paused) return;
    const frame = new Float32Array(e.inputBuffer.getChannelData(0));
    let sum = 0;
    for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
    const level = Math.sqrt(sum / frame.length);
    // The room sets the bar, not a fixed number: speech must clear both the
    // quiet end of the last ten seconds and a share of her own recent loudest.
    recent = [...recent.slice(-79), level];
    const floor = [...recent].sort((a, b) => a - b)[Math.floor(recent.length * 0.15)];
    peak = Math.max(level, peak * 0.995);
    const loud = level > Math.max(MIN_LEVEL, floor * 3, peak * VOICE_SHARE);
    if (!buf.length) {
      if (!loud) { pre = [...pre.slice(-2), frame]; return; }
      buf = [...pre, frame]; pre = []; voiced = 1; // keep a moment before the first word
      return;
    }
    buf.push(frame);
    if (loud) { voiced++; quiet = 0; } else quiet++;
    if (quiet >= PAUSE_FRAMES || buf.length >= MAX_FRAMES) flush();
  };
  src.connect(node);
  node.connect(ctx.destination);

  return {
    pause() { paused = true; buf = []; pre = []; voiced = 0; quiet = 0; },
    resume() { paused = false; },
    stop() {
      flush();
      node.disconnect(); src.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      ctx.close();
    },
  };
}

function wavBase64(frames) {
  const length = frames.reduce((n, f) => n + f.length, 0);
  const view = new DataView(new ArrayBuffer(44 + length * 2));
  const str = (o, s) => [...s].forEach((c, i) => view.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF"); view.setUint32(4, 36 + length * 2, true); str(8, "WAVEfmt ");
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, RATE, true); view.setUint32(28, RATE * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  str(36, "data"); view.setUint32(40, length * 2, true);
  let o = 44;
  for (const f of frames) for (let i = 0; i < f.length; i++, o += 2) {
    const v = Math.max(-1, Math.min(1, f[i]));
    view.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
  }
  let bin = "";
  const bytes = new Uint8Array(view.buffer);
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** File name for a recorded reply. The sample handover's replies ship in /voice. */
export function voiceKey(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(16);
}

let player = null; // the reply being played
let settle = null; // resolves the current play() when it ends or is stopped
let turnId = 0; // a later speak() or stopSpeaking() cancels an earlier one

function play(url) {
  return new Promise((resolve, reject) => {
    player = new Audio(url);
    settle = resolve;
    player.onended = resolve;
    player.onerror = reject;
    player.play().catch(reject);
  });
}

// Fallback only: the device's own voice, used when no recorded or generated
// voice is available. Which system voice reads each reply language.
const VOICES = { hi: ["hi-IN", "en-IN"], ml: ["en-IN"], en: ["en-IN", "en-GB", "en-US"] };

function deviceVoice(text, lang) {
  return new Promise((resolve) => {
    if (typeof speechSynthesis === "undefined") return resolve();
    speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    const voices = speechSynthesis.getVoices();
    const want = VOICES[lang] ?? VOICES.en;
    utter.voice = want.map((code) => voices.find((v) => v.lang === code)).find(Boolean) ?? null;
    utter.lang = utter.voice?.lang ?? want[0];
    const timer = setTimeout(resolve, 2500 + text.length * 90); // some browsers never fire onend
    utter.onend = utter.onerror = () => { clearTimeout(timer); resolve(); };
    speechSynthesis.speak(utter);
  });
}

/**
 * Speak lines aloud, one after another; resolves when finished or stopped. Each
 * line plays from its recording if one ships with the app (instant), else a
 * freshly generated human voice (needs the key, takes a few seconds), else the
 * device's own voice.
 */
export async function speak(lines, lang = "en") {
  stopSpeaking();
  const id = turnId;
  for (const line of lines) {
    if (id !== turnId) return;
    try { await play(`/voice/${voiceKey(line)}.mp3`); continue; } catch {}
    if (id !== turnId) return;
    try {
      const res = await fetch("/api/speak", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: line }) });
      if (res.ok && id === turnId) {
        const url = URL.createObjectURL(await res.blob());
        try { await play(url); continue; } finally { URL.revokeObjectURL(url); }
      }
    } catch {}
    if (id !== turnId) return;
    await deviceVoice(line, lang);
  }
}

export function stopSpeaking() {
  turnId++;
  if (player) { player.onended = player.onerror = null; player.pause(); player = null; }
  settle?.(); settle = null;
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
}
