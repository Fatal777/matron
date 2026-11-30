"use client";

import { useEffect, useRef, useState } from "react";
import { FIELDS, BED_COUNT, NURSES, initialState, applyTurn, nextShift, selectBed, modelContext } from "../lib/handover.js";
import { SAMPLE, SAMPLE_TIME } from "../lib/sample.js";
import { listen, speak, stopSpeaking } from "../lib/voice.js";

const STORE = "matron-v1";
const LABELS = { condition: "Condition", vitals: "Vitals", medicines: "Medicines", tests: "Tests", risks: "Risk" };
// What to do next, in plain words, so a nurse who has never seen the app can use it.
const HINT = {
  idle: "Tap the round button once and say “Start handover”. It keeps listening; no need to tap again.",
  capturing: "Tap a bed or say its number, then say its condition, vitals, medicines, tests and risk. After the last bed say “Done”.",
  gaps: "Red means it was not said. Tap that bed and say it now.",
  summary: "Check the board. Say “Confirm” to save, or say the correction.",
  saved: "Handover saved. Tap “Next shift” to pass the ward to the incoming nurse.",
  incoming: "Tap a bed to read it. Or ask: “Bed 6 ka kya pending hai?” When a task is finished say “Bed 6, blood report done”.",
};
const MIC_LABEL = { idle: "Tap to start", listening: "Listening · tap to stop", speaking: "Speaking" };
// Shown faintly in the next empty bed so a first-time nurse sees what to say.
const EXAMPLE = {
  condition: "e.g. stable, fever since 4 pm",
  vitals: "e.g. BP 120/80, temp 99",
  medicines: "e.g. paracetamol 500 given",
  tests: "e.g. blood report awaited",
  risks: "e.g. fall risk, or no risk",
};
const STEPS = ["Start", "Speak each bed", "Fill what is missing", "Confirm"];
const STEP_OF = { idle: 0, capturing: 1, gaps: 2, summary: 3, saved: 4 };
// One small drawing per field, used on the bed tabs and beside each row label,
// so the tab shows at a glance which of the five things has been said.
const GLYPH = {
  condition: <><circle cx="8" cy="5" r="2.6" /><path d="M2.8 14c0-2.9 2.3-4.6 5.2-4.6s5.2 1.7 5.2 4.6" /></>,
  vitals: <path d="M1.5 8.5h3l1.6-4.2 3 8.2 1.6-4h3.8" />,
  medicines: <><rect x="2.5" y="5.5" width="11" height="5" rx="2.5" transform="rotate(-45 8 8)" /><path d="M6.2 6.2l3.6 3.6" /></>,
  tests: <path d="M6 2h4M6.6 2v4.2L3.1 12.4a1.1 1.1 0 0 0 1 1.6h7.8a1.1 1.1 0 0 0 1-1.6L9.4 6.2V2M5 10.5h6" />,
  risks: <><path d="M8 2.6 14 13.2H2L8 2.6z" /><path d="M8 6.6v3.2M8 11.5v.1" /></>,
};
const Icon = ({ name }) => (
  <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{GLYPH[name]}</svg>
);
// The mark: a health cross carrying three bars of a voice waveform.
const Logo = () => (
  <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
    <path fill="currentColor" d="M12 2.5h8a2.5 2.5 0 0 1 2.5 2.5v4.5H27a2.5 2.5 0 0 1 2.5 2.5v8a2.5 2.5 0 0 1-2.5 2.5h-4.500V27a2.500 2.500 0 0 1-2.500 2.500h-8A2.500 2.500 0 0 1 9.500 27v-4.500H5A2.500 2.500 0 0 1 2.500 20v-8A2.500 2.500 0 0 1 5 9.500h4.500V5A2.500 2.500 0 0 1 12 2.500z" />
    <g fill="var(--color-surface)">
      <rect x="10.4" y="13" width="2.600" height="6" rx="1.300" />
      <rect x="14.700" y="9.500" width="2.600" height="13" rx="1.300" />
      <rect x="19" y="13" width="2.600" height="6" rx="1.300" />
    </g>
  </svg>
);

// Progress ring around a bed number: five arcs, one per field.
const R = 25, C = 2 * Math.PI * R, ARC = C / 5 - 5;
const Ring = ({ states }) => (
  <svg className="ring" viewBox="0 0 56 56" aria-hidden="true">
    {states.map((st, i) => (
      <circle key={i} cx="28" cy="28" r={R} data-s={st} strokeDasharray={`${ARC} ${C - ARC}`} transform={`rotate(${-90 + i * 72 + 3} 28 28)`} />
    ))}
  </svg>
);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export default function Page() {
  const [state, setState] = useState(initialState);
  const [mic, setMic] = useState("idle"); // idle | listening | speaking
  const [busy, setBusy] = useState(0); // phrases heard but not yet understood
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState([]);
  const [key, setKey] = useState(null); // null = unknown, then { keySet, overBudget }
  const [sample, setSample] = useState(false);


  const live = useRef(state); // latest state for async flows
  const ears = useRef(null); // open microphone, or null
  const queue = useRef(Promise.resolve()); // phrases are understood one at a time, in order
  const sampleRun = useRef(0);

  const commit = (next) => {
    live.current = next;
    setState(next);
    try { localStorage.setItem(STORE, JSON.stringify(next)); } catch {}
  };

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE));
      if (saved?.beds) commit(saved);
    } catch {}
    fetch("/api/status").then((r) => r.json()).then(setKey).catch(() => setKey({ keySet: false }));
    return () => { sampleRun.current++; stopSpeaking(); ears.current?.stop(); };
  }, []);

  // One idea of "the bed she is on": tapping a bed and saying its number do the same thing.
  const goTo = (bed) => commit(selectBed(live.current, bed));
  useEffect(() => {
    const onKey = (e) => {
      const at = live.current.current ?? 1;
      if (e.key === "ArrowRight") goTo(Math.min(BED_COUNT, at + 1));
      if (e.key === "ArrowLeft") goTo(Math.max(1, at - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function runTurn(turn, now) {
    setHeard(turn.transcript || "");
    const r = applyTurn(live.current, turn, now);
    commit(r.state);
    // A phrase that was only noise is not worth interrupting her for mid-handover.
    if (turn.intent === "noise" && ears.current && r.state.phase !== "idle") return;
    setReply(r.say);
    if (!r.say.length) return;
    ears.current?.pause(); // do not listen to our own voice
    setMic("speaking");
    await speak(r.say, r.lang);
    ears.current?.resume();
    setMic(ears.current ? "listening" : "idle");
  }

  function stopListening() {
    ears.current?.stop();
    ears.current = null;
    setMic("idle");
  }

  async function onMic() {
    if (sample) return;
    if (ears.current) return stopListening();
    if (!key?.keySet) return setReply(["Live voice: key not set. Play the sample handover to see the flow."]);
    if (key.overBudget) return setReply(["Live voice is paused: the usage limit for this demo was reached."]);
    try {
      stopSpeaking();
      ears.current = await listen((audio) => {
        setBusy((n) => n + 1);
        queue.current = queue.current.then(() => understand(audio)).finally(() => setBusy((n) => n - 1));
      });
      setMic("listening");
    } catch {
      setReply(["The microphone is blocked. Allow it for this page, then tap again."]);
    }
  }

  async function understand(audio) {
    try {
      const res = await fetch("/api/turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audio, context: modelContext(live.current) }),
      });
      const data = await res.json();
      if (data.turn) return await runTurn(data.turn);
      if (data.error === "budget") { setKey((k) => ({ ...k, overBudget: true })); stopListening(); }
      setReply([
        data.error === "key_not_set" ? "Live voice: key not set."
        : data.error === "budget" ? "Live voice is paused: the usage limit for this demo was reached."
        : "I could not reach the speech service. What you said so far is kept. Please say that again.",
      ]);
    } catch {
      setReply(["No connection. What you said so far is kept. Please say that again."]);
    }
  }

  async function playSample() {
    if (sample) { sampleRun.current++; stopSpeaking(); setSample(false); setMic("idle"); return; }
    stopListening();
    const run = ++sampleRun.current;
    setSample(true);
    commit(initialState());
    for (const turn of SAMPLE) {
      await wait(700);
      if (run !== sampleRun.current) return;
      if (turn.nextShift) { commit(nextShift(live.current)); setHeard(""); setReply([`${NURSES.incoming} takes over. Pending items stay on each bed.`]); await wait(1800); continue; }
      await runTurn(turn, SAMPLE_TIME);
      if (run !== sampleRun.current) return;
    }
    setSample(false);
  }

  function reset() {
    sampleRun.current++;
    stopSpeaking();
    stopListening();
    setSample(false);
    setHeard("");
    setReply([]);
    commit(initialState());
  }

  const showGaps = state.phase === "gaps";
  const nurse = NURSES[state.shift];
  const step = state.shift === "incoming" ? 4 : STEP_OF[state.phase];
  const gapBed = showGaps ? Object.keys(state.beds).find((n) => FIELDS.some((f) => !state.beds[n].fields[f])) : null;
  const shown = String(state.current ?? gapBed ?? 1);
  const at = Number(shown);
  const bed = state.beds[shown];
  const filled = FIELDS.filter((f) => bed.fields[f]).length;
  const complete = filled === FIELDS.length;
  const status = mic !== "idle" && state.current === at ? "Listening for this bed"
    : !bed.touched ? (showGaps ? "Not handed over" : "Not started")
    : complete ? "Complete"
    : showGaps ? `${FIELDS.length - filled} missing` : `${filled} of ${FIELDS.length}`;
  const tone = showGaps && !complete ? "gap" : complete ? "ok" : undefined;

  return (
    <div className="app">
      <header className="bar">
        <span className="brand"><Logo /><h1>Matron</h1></span>
        <p className="shift" aria-live="polite">
          <strong>{nurse}</strong>
          <span>Ward 3 · {state.shift === "incoming" ? "Taking charge" : state.phase === "saved" ? `Saved ${state.saved.at}` : "Giving charge"}</span>
        </p>
      </header>

      <main className="board">
        <nav className="rail" aria-label="Beds">
          {Object.entries(state.beds).map(([n, b]) => {
            const open = b.pending.filter((p) => !p.done).length;
            const said = FIELDS.filter((f) => b.fields[f]).length;
            return (
              <button key={n} className="chip" aria-pressed={n === shown} aria-label={`Bed ${n}, ${said} of ${FIELDS.length} said${open ? `, ${open} pending` : ""}`} onClick={() => goTo(Number(n))}>
                <Ring states={FIELDS.map((f) => (b.fields[f] ? "on" : showGaps ? "gap" : undefined))} />
                <span className="chip-num">{n}</span>
                {open > 0 && <span className="count">{open}</span>}
              </button>
            );
          })}
        </nav>

        <article className="bed" data-state={tone} aria-label={`Bed ${shown}, ${status}`}>
          <div className="bed-head">
            <h2 className="bed-num"><small>Bed</small>{shown}</h2>
            <span className="bed-status" data-tone={tone}>{status}</span>
            <span className="pager">
              <button className="page" onClick={() => goTo(at - 1)} disabled={at === 1} aria-label="Previous bed">‹</button>
              <button className="page" onClick={() => goTo(at + 1)} disabled={at === BED_COUNT} aria-label="Next bed">›</button>
            </span>
          </div>
          <p className="patient">{bed.patient}</p>
          <dl className="rows">
            {FIELDS.map((f) => (
              <div className="row" key={f}>
                <dt><Icon name={f} />{LABELS[f]}</dt>
                {bed.fields[f] ? (
                  <dd>{bed.fields[f]}{bed.unconfirmed[f] && <span className="tag">Confirm</span>}</dd>
                ) : showGaps ? <dd className="gap">Not said</dd>
                  : step <= 1 ? <dd className="empty">{EXAMPLE[f]}</dd> : <dd className="empty">—</dd>}
              </div>
            ))}
          </dl>
          {bed.pending.length > 0 && (
            <ul className="pending" aria-label="Pending">
              {bed.pending.map((p) => <li key={p.text} className={p.done ? "done" : undefined}>{p.text}</li>)}
            </ul>
          )}
        </article>
      </main>

      <footer className="dock">
        <div className="dock-in">
          <div className="talk" aria-live="polite">
            {heard && <p className="heard">“{heard}”</p>}
            <div className="reply">
              <ul>
                {reply.slice(0, 3).map((line) => <li key={line}>{line}</li>)}
                {reply.length > 3 && <li className="more">and {reply.length - 3} more, shown on the board</li>}
              </ul>
            </div>
            {state.shift === "outgoing" && step < 4 && (
              <p className="stepline">
                <span className="segs">{STEPS.map((name, i) => <i key={name} data-s={i < step ? "done" : i === step ? "now" : undefined} />)}</span>
                Step {step + 1} of {STEPS.length} · {STEPS[step]}
              </p>
            )}
            <p className={reply.length ? "hint" : "hint lead"}>{HINT[state.shift === "incoming" ? "incoming" : state.phase]}</p>
            {key && !key.keySet && <p className="note">Live voice: key not set. The sample handover runs without one.</p>}
          </div>

          <div className="mic-wrap">
            <button className="mic" data-state={mic} onClick={onMic} disabled={sample} aria-label={MIC_LABEL[mic]}>
              {mic === "listening" ? (
                <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><rect x="6" y="6" width="14" height="14" rx="3" fill="currentColor" /></svg>
              ) : (
                <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <rect x="11" y="3.5" width="8" height="15" rx="4" fill="currentColor" stroke="none" />
                  <path d="M6.5 14.5a8.5 8.5 0 0 0 17 0M15 23v3.5" />
                </svg>
              )}
            </button>
            <span className="mic-label">{sample ? "Sample playing" : busy > 0 && mic !== "speaking" ? "Writing it down…" : MIC_LABEL[mic]}</span>
          </div>

          <div className="actions">
            <button className="btn" onClick={playSample}>{sample ? "Stop sample" : "Play sample"}</button>
            {state.shift === "outgoing" && state.phase === "saved" && !sample && (
              <button className="btn primary" onClick={() => { stopListening(); commit(nextShift(live.current)); setReply([]); setHeard(""); }}>Next shift</button>
            )}
            <button className="btn quiet" onClick={reset}>Reset</button>
          </div>
        </div>
      </footer>
    </div>
  );
}
