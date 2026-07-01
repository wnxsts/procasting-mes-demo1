import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { assignTask, TaskServiceError } from "@/lib/services/task.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  machineId: z.string().min(1).nullable().optional(),
  assigneeId: z.string().min(1).nullable().optional(),
  brigade: z.string().nullable().optional(),
});

// PATCH — set machine / assignee / brigade on a task. [TECHNOLOGIST, ADMIN]
export const PATCH = withRole<RouteCtx>(["TECHNOLOGIST", "ADMIN"])(
  async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат запроса");
    }

    try {
      const task = await assignTask(
        id,
        {
          machineId: parsed.data.machineId,
          assigneeId: parsed.data.assigneeId,
          brigade: parsed.data.brigade,
        },
        { userId: auth.userId },
      );
      return ok(task);
    } catch (e) {
      if (e instanceof TaskServiceError) {
        if (e.code === "TASK_NOT_FOUND") return fail(404, e.code, e.message);
        return fail(400, e.code, e.message);
      }
      throw e;
    }
  },
);
