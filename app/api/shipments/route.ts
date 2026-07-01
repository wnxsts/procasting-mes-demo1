import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withAuth, withRole } from "@/lib/auth/guards";
import { okList, ok, fail } from "@/lib/http";
import {
  createShipment,
  listShipments,
  ShipmentError,
} from "@/lib/services/shipment.service";

export const runtime = "nodejs";

// ------------------------------- GET (list) -------------------------------

export const GET = withAuth(async (req: NextRequest): Promise<NextResponse> => {
  const url = req.nextUrl;
  const orderId = url.searchParams.get("orderId")?.trim() || undefined;
  const counterpartyId = url.searchParams.get("counterpartyId")?.trim() || undefined;
  const page = Math.max(
    1,
    Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1,
  );

  const { data, total } = await listShipments({ orderId, counterpartyId, page });
  return okList(data, total);
});

// ------------------------------- POST (create) -------------------------------

const lineSchema = z.object({
  orderItemId: z.string().min(1),
  qty: z.number().int().positive(),
});

const createSchema = z.object({
  orderId: z.string().min(1),
  carrier: z.string().optional().nullable(),
  shippedAt: z.coerce.date(),
  lines: z.array(lineSchema).min(1),
});

export const POST = withRole(["MANAGER", "WAREHOUSE", "DIRECTOR", "ADMIN"])(
  async (req: NextRequest, auth): Promise<NextResponse> => {
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат отгрузки", {
        issues: parsed.error.issues,
      });
    }
    const d = parsed.data;

    try {
      const shipment = await createShipment({
        orderId: d.orderId,
        carrier: d.carrier ?? null,
        shippedAt: d.shippedAt,
        lines: d.lines.map((l) => ({ orderItemId: l.orderItemId, qty: l.qty })),
        actorId: auth.userId,
      });
      return ok(shipment, undefined, { status: 201 });
    } catch (e) {
      if (e instanceof ShipmentError) {
        return fail(e.status, e.code, e.message);
      }
      throw e;
    }
  },
);
