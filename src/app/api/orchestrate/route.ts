import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getAuthenticatedContext } from "@/server/auth/session";
import { runOrchestrationCycle, stepNegotiation } from "@/server/engine/orchestrator";

const bodySchema = z.object({
  negotiationId: z.string().uuid().optional(),
  maxSteps: z.number().int().min(1).max(12).optional().default(12),
});

export async function POST(req: NextRequest) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }
  if (!checkRateLimit(`orchestrate:${ctx.user.id}`, 30, 60_000)) {
    return NextResponse.json({ error: "RATE_LIMITED" }, { status: 429 });
  }

  try {
    const body = bodySchema.parse(await req.json().catch(() => ({})));
    if (body.negotiationId) {
      const stepRes = await stepNegotiation(body.negotiationId);
      return NextResponse.json(stepRes);
    }
    const cycleRes = await runOrchestrationCycle(body.maxSteps);
    return NextResponse.json({ ok: true, ...cycleRes });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "ORCHESTRATION_FAILED" },
      { status: 400 }
    );
  }
}
