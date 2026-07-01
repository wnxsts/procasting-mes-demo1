import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withAuth, withRole } from "@/lib/auth/guards";
import { okList, ok, fail } from "@/lib/http";
import {
  scheduleMaintenance,
  completeMaintenance,
  listMaintenance,
  MachineError,
} from "@/lib/services/machine.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

// ------------------------------- GET (list plans) -------------------------------

export const GET = withAuth<RouteCtx>(
  async (_req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const rows = await listMaintenance(id);
    return okList(rows, rows.length);
  },
);

// ------------------------------- POST (schedule / complete) -------------------------------

const scheduleSchema = z.object({
  action: z.literal("schedule").optional(),
  scheduledAt: z.coerce.date(),
  note: z.string().nullable().optional(),
});

const completeSchema = z.object({
  action: z.literal("complete"),
  planId: z.string().min(1),
});

export const POST = withRole<RouteCtx>(["TECHNOLOGIST", "ADMIN"])(
  async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const raw = await req.json().catch(() => null);

    // Complete an existing plan.
    const completeParsed = completeSchema.safeParse(raw);
    if (completeParsed.success) {
      try {
        const done = await completeMaintenance(completeParsed.data.planId, auth.userId);
        return ok({
          id: done.id,
          doneAt: done.doneAt ? done.doneAt.toISOString() : null,
        });
      } catch (e) {
        if (e instanceof MachineError) {
          const status = e.code === "PLAN_NOT_FOUND" ? 404 : 400;
          return fail(status, e.code, e.message);
        }
        throw e;
      }
    }

    // Otherwise schedule a new plan.
    const parsed = scheduleSchema.safeParse(raw);
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат ТО", {
        issues: parsed.error.issues,
      });
    }
    try {
      const plan = await scheduleMaintenance(id, {
        scheduledAt: parsed.data.scheduledAt,
        note: parsed.data.note ?? null,
        actorId: auth.userId,
      });
      return ok(
        {
          id: plan.id,
          machineId: plan.machineId,
          scheduledAt: plan.scheduledAt.toISOString(),
          doneAt: null,
          note: plan.note,
        },
        undefined,
        { status: 201 },
      );
    } catch (e) {
      if (e instanceof MachineError) {
        const status = e.code === "NOT_FOUND" ? 404 : 400;
        return fail(status, e.code, e.message);
      }
      throw e;
    }
  },
);
