import { NextResponse, type NextRequest } from "next/server";
import { withAuth } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { getShipment } from "@/lib/services/shipment.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

// ------------------------------- GET (detail) -------------------------------

export const GET = withAuth<RouteCtx>(
  async (_req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const shipment = await getShipment(id);
    if (!shipment) {
      return fail(404, "NOT_FOUND", "Отгрузка не найдена");
    }
    return ok(shipment);
  },
);
