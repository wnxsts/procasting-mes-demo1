import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

// ------------------------------- GET (detail) -------------------------------

export const GET = withAuth<RouteCtx>(
  async (_req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;

    const task = await prisma.productionTask.findUnique({
      where: { id },
      include: {
        orderItem: {
          include: {
            product: {
              select: { id: true, code: true, name: true, unit: true },
            },
            order: { select: { id: true, number: true, status: true } },
          },
        },
        workCenter: { select: { id: true, kind: true, name: true } },
        machine: {
          select: { id: true, name: true, inventoryNo: true, status: true },
        },
        assignee: { select: { id: true, fullName: true, role: true } },
        inspections: {
          orderBy: { createdAt: "desc" },
          include: {
            checkpoint: { select: { id: true, name: true, isMandatory: true } },
            inspector: { select: { id: true, fullName: true } },
          },
        },
      },
    });
    if (!task) {
      return fail(404, "NOT_FOUND", "Задача не найдена");
    }

    return ok(task);
  },
);
