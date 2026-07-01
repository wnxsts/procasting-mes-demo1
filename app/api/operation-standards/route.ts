import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Prisma, WorkCenterKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withAuth, withRole } from "@/lib/auth/guards";
import { okList, ok, fail } from "@/lib/http";
import { logAudit } from "@/lib/services/audit.service";

export const runtime = "nodejs";

const WC_KINDS: WorkCenterKind[] = [
  "BLANKING",
  "MACHINING",
  "WELDING",
  "PAINTING",
];

// ------------------------------- GET (list) -------------------------------

export const GET = withAuth(async (req: NextRequest) => {
  const productId = req.nextUrl.searchParams.get("productId")?.trim();
  const where: Prisma.OperationStandardWhereInput = {};
  if (productId) where.productId = productId;

  const rows = await prisma.operationStandard.findMany({
    where,
    orderBy: [{ productId: "asc" }, { workCenterKind: "asc" }],
    include: {
      product: { select: { id: true, code: true, name: true } },
    },
  });
  return okList(rows, rows.length);
});

// ------------------------------- POST (create) -------------------------------

const createSchema = z.object({
  productId: z.string().min(1),
  workCenterKind: z.enum(WC_KINDS as [WorkCenterKind, ...WorkCenterKind[]]),
  normMinutes: z.number().int().positive(),
  note: z.string().optional().nullable(),
});

export const POST = withRole(["TECHNOLOGIST", "ADMIN"])(
  async (req: NextRequest, auth): Promise<NextResponse> => {
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат нормы");
    }
    const d = parsed.data;

    const existing = await prisma.operationStandard.findUnique({
      where: {
        productId_workCenterKind: {
          productId: d.productId,
          workCenterKind: d.workCenterKind,
        },
      },
      select: { id: true },
    });
    if (existing) {
      return fail(
        409,
        "DUPLICATE_STANDARD",
        "Норма для этого изделия и участка уже существует",
      );
    }

    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.operationStandard.create({
        data: {
          productId: d.productId,
          workCenterKind: d.workCenterKind,
          normMinutes: d.normMinutes,
          note: d.note ?? null,
        },
      });
      await logAudit(tx, {
        actorId: auth.userId,
        action: "OPERATION_STANDARD_CREATE",
        entity: "OperationStandard",
        entityId: created.id,
        diff: {
          productId: created.productId,
          workCenterKind: created.workCenterKind,
          normMinutes: created.normMinutes,
        },
      });
      return created;
    });
    return ok(row, undefined, { status: 201 });
  },
);
