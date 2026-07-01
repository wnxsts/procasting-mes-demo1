import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withAuth, withRole } from "@/lib/auth/guards";
import { okList, ok, fail } from "@/lib/http";
import {
  logDowntime,
  listDowntimes,
  MachineError,
} from "@/lib/services/machine.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

// ------------------------------- GET (list) -------------------------------

export const GET = withAuth<RouteCtx>(
  async (_req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const rows = await listDowntimes(id);
    return okList(rows, rows.length);
  },
);

// ------------------------------- POST (manual log) -------------------------------

const bodySchema = z.object({
  reason: z.enum([
    "PLANNED",
    "SETUP",
    "BREAKDOWN",
    "NO_MATERIAL",
    "NO_OPERATOR",
    "OTHER",
  ]),
  startedAt: z.coerce.date().optional(),
  endedAt: z.coerce.date().nullable().optional(),
  note: z.string().nullable().optional(),
});

export const POST = withRole<RouteCtx>(["TECHNOLOGIST", "ADMIN"])(
  async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат простоя", {
        issues: parsed.error.issues,
      });
    }
    try {
      const dt = await logDowntime(id, {
        reason: parsed.data.reason,
        startedAt: parsed.data.startedAt,
        endedAt: parsed.data.endedAt ?? null,
        note: parsed.data.note ?? null,
        actorId: auth.userId,
      });
      return ok(
        {
          id: dt.id,
          machineId: dt.machineId,
          reason: dt.reason,
          startedAt: dt.startedAt.toISOString(),
          endedAt: dt.endedAt ? dt.endedAt.toISOString() : null,
          note: dt.note,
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
