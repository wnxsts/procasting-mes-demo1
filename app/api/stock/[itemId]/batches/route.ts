import { NextResponse, type NextRequest } from "next/server";
import { withAuth } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { getStockItemDetail } from "@/lib/services/stock.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ itemId: string }> };

// GET batches (with availability) + reservations + moves for a stock item.
export const GET = withAuth<RouteCtx>(
  async (_req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { itemId } = await ctx.params;
    const detail = await getStockItemDetail(itemId);
    if (!detail) {
      return fail(404, "NOT_FOUND", "Позиция ТМЦ не найдена");
    }
    return ok(detail);
  },
);
