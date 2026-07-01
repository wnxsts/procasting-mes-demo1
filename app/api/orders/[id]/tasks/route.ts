import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth, withRole } from "@/lib/auth/guards";
import { okList, fail } from "@/lib/http";
import { generateRoute, TaskServiceError } from "@/lib/services/task.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

// --------------------------- GET (tasks of order) ---------------------------

export const GET = withAuth<RouteCtx>(
  async (_req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;

    const tasks = await prisma.productionTask.findMany({
      where: { orderItem: { is: { orderId: id } } },
      orderBy: [{ orderItemId: "asc" }, { seq: "asc" }],
      include: {
        orderItem: {
          select: {
            id: true,
            qty: true,
            product: { select: { id: true, code: true, name: true } },
          },
        },
        workCenter: { select: { id: true, kind: true, name: true } },
        machine: { select: { id: true, name: true, inventoryNo: true } },
        assignee: { select: { id: true, fullName: true } },
      },
    });

    return okList(tasks);
  },
);

// ----------------------------- POST (generate) -----------------------------

export const POST = withRole<RouteCtx>(["TECHNOLOGIST", "ADMIN"])(
  async (_req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    try {
      const tasks = await generateRoute(id, { userId: auth.userId });
      return okList(tasks, tasks.length);
    } catch (e) {
      if (e instanceof TaskServiceError) {
        if (e.code === "ORDER_NOT_FOUND") return fail(404, e.code, e.message);
        if (e.code === "NO_WORK_CENTERS") return fail(409, e.code, e.message);
        return fail(400, e.code, e.message);
      }
      throw e;
    }
  },
);
