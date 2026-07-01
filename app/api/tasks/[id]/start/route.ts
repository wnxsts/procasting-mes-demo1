import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { startTask, TaskServiceError } from "@/lib/services/task.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

const bodySchema = z
  .object({
    source: z.enum(["terminal", "scan"]).optional(),
  })
  .nullable()
  .optional();

/**
 * POST /api/tasks/[id]/start — start a task (RESERVED→IN_PROGRESS). Idempotent
 * for double scans. [OPERATOR(self), TECHNOLOGIST, ADMIN]
 */
export const POST = withRole<RouteCtx>(["OPERATOR", "TECHNOLOGIST", "ADMIN"])(
  async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат запроса");
    }

    try {
      const task = await startTask(
        id,
        { userId: auth.userId, role: auth.role },
        { source: parsed.data?.source },
      );
      return ok(task);
    } catch (e) {
      if (e instanceof TaskServiceError) {
        if (e.code === "TASK_NOT_FOUND") return fail(404, e.code, e.message);
        if (e.code === "FORBIDDEN") return fail(403, e.code, e.message);
        if (e.code === "TASK_NOT_STARTABLE")
          return fail(409, e.code, e.message);
        return fail(400, e.code, e.message);
      }
      throw e;
    }
  },
);
