import { NextResponse, type NextRequest } from "next/server";
import { withAuth } from "@/lib/auth/guards";
import { fail } from "@/lib/http";
import { getShipment } from "@/lib/services/shipment.service";
import { renderWaybillHtml } from "@/lib/services/shipment-print";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

// GET — printable waybill (Накладная) as an inline HTML document.

export const GET = withAuth<RouteCtx>(
  async (_req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const shipment = await getShipment(id);
    if (!shipment) {
      return fail(404, "NOT_FOUND", "Отгрузка не найдена");
    }
    const html = renderWaybillHtml(shipment);
    return new NextResponse(html, {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  },
);
