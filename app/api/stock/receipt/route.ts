import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { receiveStock, StockError } from "@/lib/services/stock.service";

export const runtime = "nodejs";

const bodySchema = z.object({
  stockItemId: z.string().min(1),
  batchNo: z.string().min(1),
  certNo: z.string().optional().nullable(),
  qtyReceived: z.number().positive(),
  receivedAt: z.coerce.date(),
});

export const POST = withRole(["WAREHOUSE", "ADMIN"])(
  async (req: NextRequest, auth): Promise<NextResponse> => {
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат прихода", {
        issues: parsed.error.issues,
      });
    }
    const d = parsed.data;
    try {
      const batch = await receiveStock({
        stockItemId: d.stockItemId,
        batchNo: d.batchNo,
        certNo: d.certNo ?? null,
        qtyReceived: d.qtyReceived,
        receivedAt: d.receivedAt,
        actorId: auth.userId,
      });
      return ok(
        {
          ...batch,
          qtyReceived: Number(batch.qtyReceived),
          qtyIssued: Number(batch.qtyIssued),
        },
        undefined,
        { status: 201 },
      );
    } catch (e) {
      if (e instanceof StockError) {
        const status = e.code === "ITEM_NOT_FOUND" ? 404 : 400;
        return fail(status, e.code, e.message);
      }
      throw e;
    }
  },
);
