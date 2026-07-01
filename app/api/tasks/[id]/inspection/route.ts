import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { openInspection, QcServiceError } from "@/lib/services/qc.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  checkpointId: z.string().min(1),
});

/**
 * POST /api/tasks/[id]/inspection — open a QC inspection for the task at the
 * given checkpoint. The task must be in QC_HOLD. Idempotent. [QC]
 */
export const POST = withRole<RouteCtx>(["QC"])(
  async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат запроса");
    }

    try {
      const inspection = await openInspection({
        taskId: id,
        checkpointId: parsed.data.checkpointId,
        inspectorId: auth.userId,
      });
      return ok(inspection, undefined, { status: 201 });
    } catch (e) {
      if (e instanceof QcServiceError) {
        if (e.code === "TASK_NOT_FOUND") {
          return fail(404, e.code, e.message);
        }
        if (e.code === "TASK_NOT_IN_QC_HOLD") {
          return fail(409, e.code, e.message);
        }
        return fail(400, e.code, e.message);
      }
      throw e;
    }
  },
);
