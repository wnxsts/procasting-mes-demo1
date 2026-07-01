import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { overrideInspection, QcServiceError } from "@/lib/services/qc.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  reason: z.string().min(1),
});

/**
 * POST /api/inspections/[id]/override — managerial override of a CONDITIONAL
 * inspection. Makes the gate treat it as passing. Reason mandatory.
 * [DIRECTOR, TECHNOLOGIST]
 */
export const POST = withRole<RouteCtx>(["DIRECTOR", "TECHNOLOGIST"])(
  async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Причина override обязательна");
    }

    try {
      const inspection = await overrideInspection({
        inspectionId: id,
        overrideById: auth.userId,
        reason: parsed.data.reason,
      });
      return ok(inspection);
    } catch (e) {
      if (e instanceof QcServiceError) {
        if (e.code === "INSPECTION_NOT_FOUND") {
          return fail(404, e.code, e.message);
        }
        if (e.code === "NOT_CONDITIONAL") {
          return fail(409, e.code, e.message);
        }
        if (e.code === "INVALID_TRANSITION") {
          return fail(409, e.code, e.message);
        }
        return fail(400, e.code, e.message);
      }
      throw e;
    }
  },
);
