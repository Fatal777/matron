// Run: node lib/handover.test.mjs
import assert from "node:assert/strict";
import { initialState, applyTurn, computeGaps, nextShift, selectBed } from "./handover.js";
import { SAMPLE } from "./sample.js";

let s = initialState();
const said = [];
for (const turn of SAMPLE) {
  if (turn.nextShift) { s = nextShift(s); continue; }
  const r = applyTurn(s, turn);
  s = r.state;
  said.push(...r.say);
}
const all = said.join("\n");

assert.match(all, /sirf 6 bed/, "bed 9 is refused");
assert.match(all, /Bed 2 ka handover hua hi nahi/, "untouched bed is reported");
assert.match(all, /Bed 3: medicines nahi bataya/, "missing field is reported");
assert.match(all, /Bed 4: risk nahi bataya/, "missing risk is reported");
assert.match(all, /Kya aapne Augmentin 1.2 g kaha/, "unclear drug is read back");
assert.equal(s.phase, "saved", "handover saves only after confirm");
assert.equal(computeGaps(s).length, 0, "no gaps after fixes");
assert.match(all, /Bed 6: Blood report pending hai/, "next shift can ask what is pending");
assert.equal(s.beds[6].pending[0].done, true, "pending item closes");
assert.equal(s.beds[3].pending.filter((p) => !p.done).length, 2, "other pending items carry forward");

// Never guess the bed; attach held info once the nurse names it.
let t = applyTurn(applyTurn(initialState(), { intent: "start", lang: "en" }).state,
  { intent: "report", lang: "en", updates: [{ bed: null, field: "vitals", value: "BP 110/70" }] });
assert.deepEqual(t.say, ["Which bed?"]);
t = applyTurn(t.state, { intent: "report", lang: "en", bedMention: 2 });
assert.equal(t.state.beds[2].fields.vitals, "BP 110/70");

// "No, not bed 2, bed 5" moves it and restores bed 2.
t = applyTurn(t.state, { intent: "report", lang: "en", move: { from: 2, to: 5 } });
assert.equal(t.state.beds[5].fields.vitals, "BP 110/70");
assert.equal(t.state.beds[2].fields.vitals, undefined);

// Live phrases: once she is on a bed, a phrase without a bed number stays on it.
t = applyTurn(applyTurn(initialState(), { intent: "start", lang: "en" }).state, { intent: "report", lang: "en", bedMention: 4 });
t = applyTurn(t.state, { intent: "report", lang: "en", updates: [{ bed: null, field: "risks", value: "Fall risk" }] });
assert.equal(t.state.beds[4].fields.risks, "Fall risk");
assert.deepEqual(t.say, []);

// Tapping a bed puts her on it: the next phrase needs no bed number.
t = applyTurn(selectBed(applyTurn(initialState(), { intent: "start", lang: "en" }).state, 5),
  { intent: "report", lang: "en", updates: [{ bed: null, field: "vitals", value: "Sugar 180" }] });
assert.equal(t.state.beds[5].fields.vitals, "Sugar 180");

assert.deepEqual(applyTurn(initialState(), { intent: "advice", lang: "en" }).say, ["I only report what was handed over."]);
console.log("ok");
