import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { setStatus, MachineError } from "@/lib/services/machine.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  status: z.enum(["RUNNING", "IDLE", "MAINTENANCE", "BREAKDOWN"]),
  reason: z
    .enum(["PLANNED", "SETUP", "BREAKDOWN", "NO_MATERIAL", "NO_OPERATOR", "OTHER"])
    .nullable()
    .optional(),
  note: z.string().nullable().optional(),
});

/**
 * POST /api/machines/:id/status — change dynamic machine status.
 * TECHNOLOGIST/ADMIN may change any machine. OPERATOR may only change a machine
 * they currently hold an active task on (layer-2 contextual check).
 */
export const POST = withRole<RouteCtx>([
  "TECHNOLOGIST",
  "ADMIN",
  "OPERATOR",
])(async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
  const { id } = await ctx.params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail(400, "INVALID_BODY", "Неверный формат запроса", {
      issues: parsed.error.issues,
    });
  }

  // Layer-2: an operator may only touch a machine assigned to one of their
  // in-flight tasks. Elevated roles bypass this check.
  if (auth.role === "OPERATOR") {
    const owns = await prisma.productionTask.findFirst({
      where: {
        machineId: id,
        assigneeId: auth.userId,
        status: { in: ["RESERVED", "IN_PROGRESS", "QC_HOLD", "REWORK"] },
      },
      select: { id: true },
    });
    if (!owns) {
      return fail(403, "FORBIDDEN", "Станок не закреплён за вами");
    }
  }

  try {
    const machine = await setStatus(id, {
      status: parsed.data.status,
      reason: parsed.data.reason ?? null,
      note: parsed.data.note ?? null,
      actorId: auth.userId,
    });
    return ok({ id: machine.id, status: machine.status });
  } catch (e) {
    if (e instanceof MachineError) {
      const status = e.code === "NOT_FOUND" ? 404 : 400;
      return fail(status, e.code, e.message);
    }
    throw e;
  }
});
