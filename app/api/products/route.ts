import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withAuth, withRole } from "@/lib/auth/guards";
import { okList, ok, fail } from "@/lib/http";
import { logAudit } from "@/lib/services/audit.service";

export const runtime = "nodejs";

// ------------------------------- GET (list) -------------------------------

export const GET = withAuth(async (req: NextRequest) => {
  const q = req.nextUrl.searchParams.get("q")?.trim();
  const where: Prisma.ProductCatalogWhereInput = {};
  if (q) {
    where.OR = [
      { code: { contains: q, mode: "insensitive" } },
      { name: { contains: q, mode: "insensitive" } },
    ];
  }
  const rows = await prisma.productCatalog.findMany({
    where,
    orderBy: { code: "asc" },
  });
  return okList(rows, rows.length);
});

// ------------------------------- POST (create) -------------------------------

const createSchema = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  unit: z.string().optional(),
  drawingNo: z.string().optional().nullable(),
  defaultSpec: z.unknown().optional().nullable(),
});

export const POST = withRole(["TECHNOLOGIST", "ADMIN"])(
  async (req: NextRequest, auth): Promise<NextResponse> => {
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат изделия");
    }
    const d = parsed.data;

    const existing = await prisma.productCatalog.findUnique({
      where: { code: d.code },
      select: { id: true },
    });
    if (existing) {
      return fail(409, "DUPLICATE_CODE", "Изделие с таким кодом уже существует");
    }

    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.productCatalog.create({
        data: {
          code: d.code,
          name: d.name,
          unit: d.unit ?? "шт",
          drawingNo: d.drawingNo ?? null,
          defaultSpec: (d.defaultSpec ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        },
      });
      await logAudit(tx, {
        actorId: auth.userId,
        action: "PRODUCT_CREATE",
        entity: "ProductCatalog",
        entityId: created.id,
        diff: { code: created.code },
      });
      return created;
    });
    return ok(row, undefined, { status: 201 });
  },
);
