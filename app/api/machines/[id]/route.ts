import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withAuth, withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import {
  getMachineDetail,
  updateMachine,
  MachineError,
} from "@/lib/services/machine.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

// ------------------------------- GET (detail) -------------------------------

export const GET = withAuth<RouteCtx>(
  async (_req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const machine = await getMachineDetail(id);
    if (!machine) {
      return fail(404, "NOT_FOUND", "Станок не найден");
    }
    return ok(machine);
  },
);

// ------------------------------- PATCH (update card) -------------------------------

const patchSchema = z.object({
  name: z.string().min(1).optional(),
  serialNo: z.string().nullable().optional(),
  kind: z.enum(["CNC", "LATHE", "MILLING", "LASER", "OTHER"]).optional(),
  workCenterId: z.string().min(1).optional(),
  maintenanceIntervalHours: z.number().int().positive().nullable().optional(),
});

export const PATCH = withRole<RouteCtx>(["TECHNOLOGIST", "ADMIN"])(
  async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const parsed = patchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат запроса", {
        issues: parsed.error.issues,
      });
    }
    try {
      const updated = await updateMachine(id, {
        ...parsed.data,
        actorId: auth.userId,
      });
      return ok({ ...updated, runningHours: Number(updated.runningHours) });
    } catch (e) {
      if (e instanceof MachineError) {
        const status = e.code === "NOT_FOUND" ? 404 : 400;
        return fail(status, e.code, e.message);
      }
      throw e;
    }
  },
);
