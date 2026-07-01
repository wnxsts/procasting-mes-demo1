import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { reserveForOrder } from "@/lib/services/stock.service";

export const runtime = "nodejs";

const lineSchema = z.object({
  stockItemId: z.string().min(1),
  qty: z.number().positive(),
});

const bodySchema = z.object({
  orderId: z.string().min(1),
  lines: z.array(lineSchema).min(1),
});

// Manual material reservation for an order (FIFO, race-safe). Returns the
// shortfall list when stock is insufficient — does NOT block the order.
export const POST = withRole(["WAREHOUSE", "ADMIN"])(
  async (req: NextRequest, auth): Promise<NextResponse> => {
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат резерва", {
        issues: parsed.error.issues,
      });
    }
    const d = parsed.data;

    const order = await prisma.order.findUnique({
      where: { id: d.orderId },
      select: { id: true },
    });
    if (!order) {
      return fail(404, "NOT_FOUND", "Заказ не найден");
    }

    const result = await prisma.$transaction((tx) =>
      reserveForOrder(tx, d.orderId, d.lines, auth.userId),
    );
    return ok(result);
  },
);
