import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth } from "@/lib/auth/guards";
import { okList, fail } from "@/lib/http";
import { getOrderMaterialReadiness } from "@/lib/services/bom.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

// Material readiness for an order: required (BOM × qty) vs reserved vs available
// vs shortfall, per stock item. Read-only — any authenticated role. [GET]
export const GET = withAuth<RouteCtx>(
  async (_req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const order = await prisma.order.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!order) return fail(404, "NOT_FOUND", "Заказ не найден");
    const rows = await getOrderMaterialReadiness(id);
    return okList(rows, rows.length);
  },
);
