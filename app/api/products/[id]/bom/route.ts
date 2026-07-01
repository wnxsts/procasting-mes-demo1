import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAuth, withRole } from "@/lib/auth/guards";
import { okList, ok, fail } from "@/lib/http";
import { getBomForProduct, setBomLine, BomError } from "@/lib/services/bom.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

// ------------------------------- GET (list BOM) -------------------------------

export const GET = withAuth<RouteCtx>(
  async (_req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const product = await prisma.productCatalog.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!product) return fail(404, "NOT_FOUND", "Изделие не найдено");
    const rows = await getBomForProduct(id);
    return okList(rows, rows.length);
  },
);

// ------------------------------- POST (upsert line) -------------------------------

const bodySchema = z.object({
  stockItemId: z.string().min(1),
  qtyPerUnit: z.number().positive(),
  note: z.string().nullable().optional(),
});

export const POST = withRole<RouteCtx>(["TECHNOLOGIST", "ADMIN"])(
  async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат строки спецификации", {
        issues: parsed.error.issues,
      });
    }
    const d = parsed.data;

    try {
      const row = await setBomLine({
        productId: id,
        stockItemId: d.stockItemId,
        qtyPerUnit: d.qtyPerUnit,
        note: d.note ?? null,
        actorId: auth.userId,
      });
      return ok(row, undefined, { status: 201 });
    } catch (e) {
      if (e instanceof BomError) {
        const status = e.code === "INVALID_QTY" ? 400 : 404;
        return fail(status, e.code, e.message);
      }
      throw e;
    }
  },
);
