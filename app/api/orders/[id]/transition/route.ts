import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { OrderStatus } from "@prisma/client";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import {
  transitionOrder,
  OrderTransitionError,
} from "@/lib/services/order.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

const ORDER_STATUSES: OrderStatus[] = [
  "NEW",
  "IN_WORK",
  "PRODUCTION",
  "QC",
  "READY",
  "PARTIALLY_SHIPPED",
  "SHIPPED",
  "ON_HOLD",
  "CANCELLED",
];

const bodySchema = z.object({
  to: z.enum(ORDER_STATUSES as [OrderStatus, ...OrderStatus[]]),
  reason: z.string().optional().nullable(),
});

// Role gate covers manual transitions incl. CANCEL (MANAGER/ADMIN/DIRECTOR);
// FSM validates the actual legality of the requested transition.
export const POST = withRole<RouteCtx>(["MANAGER", "ADMIN", "DIRECTOR"])(
  async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат запроса");
    }

    try {
      const order = await transitionOrder({
        orderId: id,
        to: parsed.data.to,
        reason: parsed.data.reason ?? null,
        actor: { userId: auth.userId },
      });
      return ok(order);
    } catch (e) {
      if (e instanceof OrderTransitionError) {
        if (e.code === "QC_GATE_BLOCKED") {
          return fail(403, "QC_GATE_BLOCKED", e.message);
        }
        return fail(409, "INVALID_TRANSITION", e.message);
      }
      throw e;
    }
  },
);
