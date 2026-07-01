import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { logAudit } from "@/lib/services/audit.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  code: z.string().min(1).optional(),
  name: z.string().min(1).optional(),
  unit: z.string().optional(),
  drawingNo: z.string().nullable().optional(),
  defaultSpec: z.unknown().optional().nullable(),
  isActive: z.boolean().optional(),
});

export const PATCH = withRole<RouteCtx>(["TECHNOLOGIST", "ADMIN"])(
  async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const parsed = patchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат запроса");
    }
    const d = parsed.data;

    const before = await prisma.productCatalog.findUnique({ where: { id } });
    if (!before) {
      return fail(404, "NOT_FOUND", "Изделие не найдено");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.productCatalog.update({
        where: { id },
        data: {
          ...(d.code !== undefined ? { code: d.code } : {}),
          ...(d.name !== undefined ? { name: d.name } : {}),
          ...(d.unit !== undefined ? { unit: d.unit } : {}),
          ...(d.drawingNo !== undefined ? { drawingNo: d.drawingNo } : {}),
          ...(d.defaultSpec !== undefined
            ? {
                defaultSpec: (d.defaultSpec ??
                  Prisma.JsonNull) as Prisma.InputJsonValue,
              }
            : {}),
          ...(d.isActive !== undefined ? { isActive: d.isActive } : {}),
        },
      });
      await logAudit(tx, {
        actorId: auth.userId,
        action: "PRODUCT_UPDATE",
        entity: "ProductCatalog",
        entityId: id,
        diff: { after: d } as Prisma.InputJsonValue,
      });
      return row;
    });

    return ok(updated);
  },
);
