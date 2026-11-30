// A scripted handover, already understood. It runs through the same applyTurn
// logic as live speech, so the flow can be seen without a microphone or a key.
const u = (bed, field, value, uncertain = false) => ({ bed, field, value, uncertain });

// Fixed clock for the sample, so its "saved at" reply matches the recorded voice clip.
export const SAMPLE_TIME = new Date(2026, 0, 1, 20, 0);

export const SAMPLE = [
  { transcript: "Start handover.", lang: "hi", intent: "start" },
  {
    transcript: "Bed 6, post-op day two, fever tha at 4 pm, temp 100.4, paracetamol 500 de diya, blood report pending hai, fall risk nahi hai.",
    lang: "hi", intent: "report",
    updates: [u(6, "condition", "Post-op day 2, fever at 4 pm"), u(6, "vitals", "Temp 100.4 °F"), u(6, "medicines", "Paracetamol 500 given"), u(6, "tests", "Blood report"), u(6, "risks", "No fall risk")],
    pending: [{ bed: 6, text: "Blood report" }],
  },
  {
    transcript: "Bed 1 stable hai, BP 120/80, IV fluids chal raha hai, drain output 10 pm ko check karna hai, infection risk hai.",
    lang: "hi", intent: "report",
    updates: [u(1, "condition", "Stable"), u(1, "vitals", "BP 120/80"), u(1, "medicines", "IV fluids running"), u(1, "tests", "Drain output check at 10 pm"), u(1, "risks", "Infection risk")],
    pending: [{ bed: 1, text: "Drain output check at 10 pm" }],
  },
  {
    transcript: "Bed 3, dengue, platelet 90 thousand, temp 99, bleeding risk hai, repeat platelet kal subah.",
    lang: "hi", intent: "report",
    updates: [u(3, "condition", "Dengue, platelets 90,000"), u(3, "vitals", "Temp 99 °F"), u(3, "tests", "Repeat platelet count tomorrow morning"), u(3, "risks", "Bleeding risk")],
    pending: [{ bed: 3, text: "Repeat platelet count" }],
  },
  {
    transcript: "Bed 4, hip fracture, surgery kal hai, BP 140/90, tramadol diya at 6 pm, ECG normal hai.",
    lang: "hi", intent: "report",
    updates: [u(4, "condition", "Hip fracture, surgery tomorrow"), u(4, "vitals", "BP 140/90"), u(4, "medicines", "Tramadol given at 6 pm"), u(4, "tests", "ECG done, normal")],
  },
  {
    transcript: "Bed 5, diabetic foot, sugar 210, insulin 8 units diya, wound swab report pending, infection risk.",
    lang: "hi", intent: "report",
    updates: [u(5, "condition", "Diabetic foot ulcer, dressing done"), u(5, "vitals", "Blood sugar 210"), u(5, "medicines", "Insulin 8 units given"), u(5, "tests", "Wound swab report"), u(5, "risks", "Infection risk")],
    pending: [{ bed: 5, text: "Wound swab report" }],
  },
  { transcript: "Bed 9, vitals normal.", lang: "hi", intent: "report", updates: [u(9, "vitals", "Normal")] },
  { transcript: "Done.", lang: "hi", intent: "done" },
  {
    transcript: "Bed 3, IV fluids chal raha hai, paracetamol 10 pm ko due hai.",
    lang: "hi", intent: "report",
    updates: [u(3, "medicines", "IV fluids running; paracetamol due at 10 pm")],
    pending: [{ bed: 3, text: "Paracetamol at 10 pm" }],
  },
  { transcript: "Bed 4, fall risk high hai.", lang: "hi", intent: "report", updates: [u(4, "risks", "High fall risk")] },
  {
    transcript: "Bed 2, pneumonia, SpO2 94 on 2 litre oxygen, Augmentin 1.2 gram diya.",
    lang: "hi", intent: "report",
    updates: [u(2, "condition", "Pneumonia"), u(2, "vitals", "SpO2 94% on 2 L oxygen"), u(2, "medicines", "Augmentin 1.2 g", true)],
  },
  { transcript: "Haan.", lang: "hi", intent: "confirm" },
  {
    transcript: "Bed 2, chest X-ray pending hai, aspiration risk.",
    lang: "hi", intent: "report",
    updates: [u(2, "tests", "Chest X-ray"), u(2, "risks", "Aspiration risk")],
    pending: [{ bed: 2, text: "Chest X-ray" }],
  },
  { transcript: "Haan, theek hai.", lang: "hi", intent: "confirm" },
  { nextShift: true },
  { transcript: "Bed 6 ka kya pending hai?", lang: "hi", intent: "query", queryBed: 6 },
  { transcript: "Bed 6, blood report done.", lang: "hi", intent: "close", close: [{ bed: 6, index: 0 }] },
];
