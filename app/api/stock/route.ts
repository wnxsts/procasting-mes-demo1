import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withAuth, withRole } from "@/lib/auth/guards";
import { okList, ok, fail } from "@/lib/http";
import {
  listStockItems,
  createStockItem,
  StockError,
} from "@/lib/services/stock.service";

export const runtime = "nodejs";

// ------------------------------- GET (list) -------------------------------

export const GET = withAuth(async (req: NextRequest): Promise<NextResponse> => {
  const q = req.nextUrl.searchParams.get("q")?.trim() || undefined;
  const rows = await listStockItems(q);
  return okList(rows, rows.length);
});

// ------------------------------- POST (create item) -------------------------------

const createSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  unit: z.string().optional(),
  minQty: z.number().nonnegative().optional(),
});

export const POST = withRole(["WAREHOUSE", "ADMIN"])(
  async (req: NextRequest, auth): Promise<NextResponse> => {
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат позиции ТМЦ", {
        issues: parsed.error.issues,
      });
    }
    try {
      const item = await createStockItem({
        code: parsed.data.code,
        name: parsed.data.name,
        unit: parsed.data.unit,
        minQty: parsed.data.minQty,
        actorId: auth.userId,
      });
      return ok({ ...item, minQty: Number(item.minQty) }, undefined, { status: 201 });
    } catch (e) {
      if (e instanceof StockError && e.code === "CODE_TAKEN") {
        return fail(409, e.code, e.message);
      }
      throw e;
    }
  },
);
