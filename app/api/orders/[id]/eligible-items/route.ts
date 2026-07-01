import { NextResponse, type NextRequest } from "next/server";
import { withAuth } from "@/lib/auth/guards";
import { okList, fail } from "@/lib/http";
import { eligibleItems, ShipmentError } from "@/lib/services/shipment.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

// GET — order items that can still be shipped (passed QC + qty remaining).

export const GET = withAuth<RouteCtx>(
  async (_req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    try {
      const rows = await eligibleItems(id);
      return okList(rows, rows.length);
    } catch (e) {
      if (e instanceof ShipmentError) {
        return fail(e.status, e.code, e.message);
      }
      throw e;
    }
  },
);
