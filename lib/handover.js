// Handover logic. Plain code on purpose: the model only transcribes and fills
// fields; every gap, refusal and reply is decided here so nothing is invented.

export const FIELDS = ["condition", "vitals", "medicines", "tests", "risks"];
export const BED_COUNT = 6;

const PATIENTS = {
  1: "F · 54 · Post-op appendectomy",
  2: "M · 67 · Pneumonia",
  3: "F · 31 · Dengue fever",
  4: "M · 72 · Hip fracture, pre-op",
  5: "F · 45 · Diabetic foot ulcer",
  6: "M · 58 · Hernia repair, post-op day 2",
};

export const NURSES = { outgoing: "Anitha K.", incoming: "Rekha S." };

export function initialState() {
  const beds = {};
  for (let b = 1; b <= BED_COUNT; b++) {
    beds[b] = { patient: PATIENTS[b], fields: {}, unconfirmed: {}, pending: [], touched: false };
  }
  return { shift: "outgoing", phase: "idle", beds, ask: null, last: [], saved: null, current: null };
}

const LABEL = {
  en: { condition: "condition", vitals: "vitals", medicines: "medicines", tests: "pending tests", risks: "risk" },
  hi: { condition: "condition", vitals: "vitals", medicines: "medicines", tests: "pending tests", risks: "risk" },
};

// ponytail: replies exist in English and Hinglish only. Malayalam speech is
// understood but answered in English; add an `ml` table here to change that.
const T = {
  en: {
    start: "Okay, start with any bed.",
    whichBed: "Which bed?",
    onlySix: `This ward has only ${BED_COUNT} beds.`,
    notHanded: (b) => `Bed ${b} was not handed over at all.`,
    missing: (b, f) => `Bed ${b}: ${f} not mentioned.`,
    confirmQ: (v) => `Did you say ${v}?`,
    repeat: (b, f) => `Bed ${b}, I did not catch the ${f}. Please repeat.`,
    summaryAsk: "All beds covered. Say confirm to save.",
    saved: (by, at) => `Handover saved. ${by}, ${at}.`,
    pending: (b, list) => `Bed ${b}: ${list} pending.`,
    none: (b) => `Bed ${b}: nothing pending.`,
    closed: (b, t) => `Bed ${b}: ${t} marked done.`,
    advice: "I only report what was handed over.",
    noise: "I did not catch that. Please repeat.",
    notStarted: "Say start handover first.",
  },
  hi: {
    start: "Theek hai, kisi bhi bed se shuru kijiye.",
    whichBed: "Kaunsa bed?",
    onlySix: `Is ward mein sirf ${BED_COUNT} bed hain.`,
    notHanded: (b) => `Bed ${b} ka handover hua hi nahi.`,
    missing: (b, f) => `Bed ${b}: ${f} nahi bataya.`,
    confirmQ: (v) => `Kya aapne ${v} kaha?`,
    repeat: (b, f) => `Bed ${b}, ${f} samajh nahi aaya. Dobara boliye.`,
    summaryAsk: "Sab bed ho gaye. Save karne ke liye confirm boliye.",
    saved: (by, at) => `Handover save ho gaya. ${by}, ${at}.`,
    pending: (b, list) => `Bed ${b}: ${list} pending hai.`,
    none: (b) => `Bed ${b}: kuch pending nahi hai.`,
    closed: (b, t) => `Bed ${b}: ${t} done mark kar diya.`,
    advice: "Main sirf wahi batati hoon jo handover mein bola gaya.",
    noise: "Samajh nahi aaya. Dobara boliye.",
    notStarted: "Pehle start handover boliye.",
  },
};

/** Every reply whose wording is fixed, in both languages, so each can be pre-recorded. */
export function standardLines() {
  const lines = [];
  for (const lang of Object.keys(T)) {
    const t = T[lang];
    lines.push(t.start, t.whichBed, t.onlySix, t.summaryAsk, t.advice, t.noise, t.notStarted);
    for (let b = 1; b <= BED_COUNT; b++) {
      lines.push(t.notHanded(b), t.none(b));
      for (const f of FIELDS) lines.push(t.missing(b, LABEL[lang][f]), t.repeat(b, LABEL[lang][f]));
    }
  }
  return lines;
}

const validBed = (b) => Number.isInteger(b) && b >= 1 && b <= BED_COUNT;
const openPending = (bed) => bed.pending.filter((p) => !p.done);

/** What is still unsaid. Returns [{bed, field|null}] — field null = bed never mentioned. */
export function computeGaps(state) {
  const gaps = [];
  for (let b = 1; b <= BED_COUNT; b++) {
    const bed = state.beds[b];
    if (!bed.touched) { gaps.push({ bed: b, field: null }); continue; }
    for (const f of FIELDS) if (!bed.fields[f]) gaps.push({ bed: b, field: f });
  }
  return gaps;
}

function sayGaps(gaps, t, label) {
  return gaps.map((g) => (g.field ? t.missing(g.bed, label[g.field]) : t.notHanded(g.bed)));
}

/**
 * Apply one understood utterance. `turn` comes from the model (or the sample
 * script) and is treated as untrusted: beds are range-checked, fields whitelisted.
 * Returns { state, say: string[], lang }.
 */
export function applyTurn(prev, turn, now = new Date()) {
  const s = structuredClone(prev);
  const lang = T[turn.lang] ? turn.lang : "en";
  const t = T[lang];
  const label = LABEL[lang];
  const say = [];
  let wrote = false; // did this utterance put anything on the board
  const done = (extra) => ({ state: s, say: extra ? [...say, extra] : say, lang });

  if (turn.intent === "advice") return done(t.advice);
  if (turn.intent === "noise") return done(t.noise);

  if (turn.intent === "start") {
    s.phase = "capturing";
    s.current = null;
    return done(t.start);
  }

  if (turn.intent === "query") {
    if (!validBed(turn.queryBed)) return done(turn.queryBed == null ? t.whichBed : t.onlySix);
    const open = openPending(s.beds[turn.queryBed]);
    return done(open.length ? t.pending(turn.queryBed, open.map((p) => p.text).join(", ")) : t.none(turn.queryBed));
  }

  if (turn.intent === "close") {
    for (const c of turn.close || []) {
      if (!validBed(c.bed)) { say.push(t.onlySix); continue; }
      const item = openPending(s.beds[c.bed])[c.index ?? 0];
      if (item) { item.done = true; say.push(t.closed(c.bed, item.text)); }
      else say.push(t.none(c.bed));
    }
    return done();
  }

  // Answer to "Did you say …?"
  if (s.ask?.type === "confirm" && (turn.intent === "confirm" || turn.intent === "deny")) {
    const { bed, field } = s.ask;
    delete s.beds[bed].unconfirmed[field];
    if (turn.intent === "deny") { delete s.beds[bed].fields[field]; say.push(t.repeat(bed, label[field])); }
    s.ask = null;
    wrote = true;
    return finish();
  }

  if (turn.intent === "confirm" && s.phase === "summary") {
    const at = now.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
    s.phase = "saved";
    s.saved = { by: NURSES.outgoing, at };
    s.current = null;
    return done(t.saved(s.saved.by, at));
  }

  if (s.phase === "idle" || s.phase === "saved") {
    if (s.shift === "outgoing" && s.phase === "idle") return done(t.notStarted);
    return done(t.noise);
  }

  // "No, not bed 6, bed 3": move what the last utterance wrote.
  if (turn.move && validBed(turn.move.from) && validBed(turn.move.to)) {
    for (const u of s.last.filter((u) => u.bed === turn.move.from)) {
      s.beds[turn.move.to].fields[u.field] = s.beds[u.bed].fields[u.field];
      s.beds[turn.move.to].touched = true;
      if (u.prev === undefined) delete s.beds[u.bed].fields[u.field];
      else s.beds[u.bed].fields[u.field] = u.prev;
    }
    s.last = [];
  }

  // The nurse answered "Which bed?" with just a bed number.
  let updates = (turn.updates || []).filter((u) => FIELDS.includes(u.field) && u.value);
  if (s.ask?.type === "bed" && turn.bedMention != null && !updates.length) {
    updates = s.ask.held.map((u) => ({ ...u, bed: turn.bedMention }));
    s.ask = null;
  }

  // Live speech arrives phrase by phrase: "Bed 2." … "BP 120/80." A phrase with
  // no bed number belongs to the bed she is on (shown highlighted on the board).
  // With no bed in play the app still asks rather than guesses.
  if (validBed(turn.bedMention)) s.current = turn.bedMention;
  const held = [];
  const last = [];
  let outOfRange = false;
  for (let u of updates) {
    if (u.bed == null && s.current) u = { ...u, bed: s.current };
    if (u.bed == null) { held.push(u); continue; } // never guess the bed
    if (!validBed(u.bed)) { outOfRange = true; continue; }
    const bed = s.beds[u.bed];
    last.push({ bed: u.bed, field: u.field, prev: bed.fields[u.field] });
    bed.fields[u.field] = String(u.value).slice(0, 120);
    bed.touched = true;
    s.current = u.bed;
    if (u.uncertain) bed.unconfirmed[u.field] = true;
    else delete bed.unconfirmed[u.field];
  }
  if (last.length) { s.last = last; wrote = true; }

  for (const p of turn.pending || []) {
    if (!validBed(p.bed) || !p.text) continue;
    const list = s.beds[p.bed].pending;
    if (!list.some((x) => x.text.toLowerCase() === p.text.toLowerCase())) list.push({ text: String(p.text).slice(0, 80), done: false });
  }

  if (outOfRange || (turn.bedMention != null && !validBed(turn.bedMention))) say.push(t.onlySix);
  for (const u of turn.unclear || []) if (validBed(u.bed) && FIELDS.includes(u.field)) say.push(t.repeat(u.bed, label[u.field]));
  if (held.length) { s.ask = { type: "bed", held }; say.push(t.whichBed); return done(); }

  const unsure = updates.find((u) => u.uncertain && validBed(u.bed));
  if (unsure) { s.ask = { type: "confirm", bed: unsure.bed, field: unsure.field }; say.push(t.confirmQ(unsure.value)); return done(); }

  if (turn.intent === "done") { s.phase = "gaps"; s.current = null; }
  return finish();

  function finish() {
    if (s.phase === "gaps") {
      const gaps = computeGaps(s);
      // Read the whole list once, on "done". After that stay brief so she is not
      // talked over: only what the bed she is on still needs, and the rest of
      // the list again once that bed is complete. A bare bed number gets no reply.
      const here = gaps.filter((g) => g.bed === s.current);
      // Bed finished: step off it, so the next phrase must name (or tap) a bed.
      if (wrote && !here.length) s.current = null;
      const brief = turn.intent === "done" ? gaps : !wrote ? [] : here.length ? here : gaps;
      if (gaps.length) say.push(...sayGaps(brief, t, label));
      else { s.phase = "summary"; say.push(...summaryLines(s), t.summaryAsk); }
    }
    return done();
  }
}

export function summaryLines(state) {
  return Object.entries(state.beds).map(([b, bed]) => {
    const open = openPending(bed);
    return `Bed ${b}: ${bed.fields.condition}${open.length ? `; pending ${open.map((p) => p.text).join(", ")}` : ""}.`;
  });
}

/** The nurse tapped a bed: she is on that bed now, and speech lands there. */
export function selectBed(prev, bed) {
  return validBed(bed) ? { ...prev, current: bed } : prev;
}

/** Incoming nurse takes over: notes and open pending items stay on the bed. */
export function nextShift(prev) {
  const s = structuredClone(prev);
  s.shift = "incoming";
  s.ask = null;
  s.last = [];
  s.current = null;
  return s;
}

/** Compact context for the model so it can resolve "yes", "bed 3" and "done". */
export function modelContext(state) {
  return {
    shift: state.shift,
    phase: state.phase,
    waitingFor: state.ask?.type === "bed" ? "bed number" : state.ask?.type === "confirm" ? "yes or no" : null,
    pending: Object.fromEntries(Object.entries(state.beds).map(([b, bed]) => [b, openPending(bed).map((p) => p.text)])),
  };
}
