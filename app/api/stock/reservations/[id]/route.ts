import { NextResponse, type NextRequest } from "next/server";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { releaseReservation, StockError } from "@/lib/services/stock.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

// Release (free) a stock reservation. [WAREHOUSE, ADMIN]
export const DELETE = withRole<RouteCtx>(["WAREHOUSE", "ADMIN"])(
  async (_req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    try {
      const released = await releaseReservation(id, auth.userId);
      return ok({
        ...released,
        qty: Number(released.qty),
      });
    } catch (e) {
      if (e instanceof StockError && e.code === "RESERVATION_NOT_FOUND") {
        return fail(404, e.code, e.message);
      }
      throw e;
    }
  },
);
