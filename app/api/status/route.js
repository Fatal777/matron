import { keySet, spent, MODEL, BUDGET } from "../../../lib/model.js";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!keySet()) return Response.json({ keySet: false });
  const usage = spent();
  return Response.json({ keySet: true, model: MODEL, usage, budget: BUDGET, overBudget: usage != null && usage >= BUDGET });
}
