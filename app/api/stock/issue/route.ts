import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { issueFIFO, StockError } from "@/lib/services/stock.service";

export const runtime = "nodejs";

const bodySchema = z.object({
  stockItemId: z.string().min(1),
  qty: z.number().positive(),
  taskId: z.string().optional().nullable(),
  orderId: z.string().optional().nullable(),
});

export const POST = withRole(["WAREHOUSE", "ADMIN"])(
  async (req: NextRequest, auth): Promise<NextResponse> => {
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат списания", {
        issues: parsed.error.issues,
      });
    }
    const d = parsed.data;
    try {
      const result = await issueFIFO({
        stockItemId: d.stockItemId,
        qty: d.qty,
        taskId: d.taskId ?? null,
        orderId: d.orderId ?? null,
        actorId: auth.userId,
      });
      return ok(result);
    } catch (e) {
      if (e instanceof StockError) {
        const status = e.code === "INSUFFICIENT_STOCK" ? 409 : 400;
        return fail(status, e.code, e.message);
      }
      throw e;
    }
  },
);
