import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedContext } from "@/server/auth/session";
import { repo } from "@/server/db/store";
import { runOrchestrationCycle } from "@/server/engine/orchestrator";

const patchSchema = z.object({
  action: z.enum(["ACTIVATE", "PAUSE", "CANCEL"]),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const ctx = await getAuthenticatedContext();
  if (!ctx) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  try {
    const { id } = await context.params;
    const { action } = patchSchema.parse(await req.json());

    if (action === "ACTIVATE") {
      const res = await repo.activateAgentAtomic(id, ctx.user.id);
      if (!res.ok) {
        return NextResponse.json(
          {
            error: res.reason,
            usedSlots: res.usedSlots,
            totalSlots: res.totalSlots,
          },
          { status: 409 }
        );
      }
      const orchestration = await runOrchestrationCycle(12);
      return NextResponse.json({
        ok: true,
        agent: res.agent,
        usedSlots: res.usedSlots,
        totalSlots: res.totalSlots,
        orchestration,
      });
    }

    const res = await repo.transitionAgentLifecycle({
      agentId: id,
      userId: ctx.user.id,
      action,
    });
    if (!res.ok) {
      return NextResponse.json({ error: res.reason || "LIFECYCLE_ERROR" }, { status: 400 });
    }
    await runOrchestrationCycle(6);
    return NextResponse.json({ ok: true, agent: res.agent });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "INVALID_REQUEST" },
      { status: 400 }
    );
  }
}
