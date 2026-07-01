import { NextResponse, type NextRequest } from "next/server";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { finishTask, TaskServiceError } from "@/lib/services/task.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

/**
 * POST /api/tasks/[id]/finish — finish a task (IN_PROGRESS → QC_HOLD | DONE).
 * actualMinutes/deviationMinutes derived server-side. Idempotent for double
 * scans. [OPERATOR(self), TECHNOLOGIST, ADMIN]
 */
export const POST = withRole<RouteCtx>(["OPERATOR", "TECHNOLOGIST", "ADMIN"])(
  async (_req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    try {
      const task = await finishTask(id, {
        userId: auth.userId,
        role: auth.role,
      });
      return ok(task);
    } catch (e) {
      if (e instanceof TaskServiceError) {
        if (e.code === "TASK_NOT_FOUND") return fail(404, e.code, e.message);
        if (e.code === "FORBIDDEN") return fail(403, e.code, e.message);
        if (e.code === "TASK_NOT_FINISHABLE")
          return fail(409, e.code, e.message);
        return fail(400, e.code, e.message);
      }
      throw e;
    }
  },
);
