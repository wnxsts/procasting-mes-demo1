import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Prisma, OrderStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withAuth, withRole } from "@/lib/auth/guards";
import { okList, ok, fail } from "@/lib/http";
import { createOrder } from "@/lib/services/order.service";

export const runtime = "nodejs";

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

// ------------------------------- GET (list) -------------------------------

export const GET = withAuth(async (req: NextRequest) => {
  const url = req.nextUrl;
  const statusParam = url.searchParams.get("status");
  const q = url.searchParams.get("q")?.trim();
  const page = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
  const pageSize = 20;

  const where: Prisma.OrderWhereInput = {};
  if (statusParam && (ORDER_STATUSES as string[]).includes(statusParam)) {
    where.status = statusParam as OrderStatus;
  }
  if (q) {
    where.OR = [
      { number: { contains: q, mode: "insensitive" } },
      { counterparty: { name: { contains: q, mode: "insensitive" } } },
    ];
  }

  const [rows, total] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        counterparty: { select: { id: true, name: true, kind: true } },
        manager: { select: { id: true, fullName: true } },
        _count: { select: { items: true } },
      },
    }),
    prisma.order.count({ where }),
  ]);

  const data = rows.map((o) => ({
    id: o.id,
    number: o.number,
    status: o.status,
    currency: o.currency,
    vatRate: Number(o.vatRate),
    deadline: o.deadline,
    note: o.note,
    counterparty: o.counterparty,
    manager: o.manager,
    itemCount: o._count.items,
    createdAt: o.createdAt,
  }));

  return okList(data, total);
});

// ------------------------------- POST (create) -------------------------------

const itemSchema = z.object({
  productId: z.string().min(1),
  qty: z.number().int().positive(),
  unitPrice: z.number().nonnegative(),
  drawingNo: z.string().optional().nullable(),
  spec: z.unknown().optional().nullable(),
});

const createSchema = z.object({
  counterpartyId: z.string().min(1),
  managerId: z.string().min(1),
  deadline: z.coerce.date(),
  currency: z.string().optional(),
  vatRate: z.number().optional(),
  note: z.string().optional().nullable(),
  items: z.array(itemSchema).min(1),
});

export const POST = withRole(["MANAGER", "ADMIN"])(
  async (req: NextRequest, auth): Promise<NextResponse> => {
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат заказа", {
        issues: parsed.error.issues,
      });
    }
    const d = parsed.data;

    try {
      const order = await createOrder({
        counterpartyId: d.counterpartyId,
        managerId: d.managerId,
        deadline: d.deadline,
        currency: d.currency,
        vatRate: d.vatRate,
        note: d.note ?? null,
        items: d.items.map((it) => ({
          productId: it.productId,
          qty: it.qty,
          unitPrice: it.unitPrice,
          drawingNo: it.drawingNo ?? null,
          spec: (it.spec ?? null) as Prisma.InputJsonValue | null,
        })),
        actorId: auth.userId,
      });
      return ok(order, undefined, { status: 201 });
    } catch (e) {
      if (e instanceof Error && e.message === "ORDER_NO_ITEMS") {
        return fail(400, "ORDER_NO_ITEMS", "Заказ должен содержать позиции");
      }
      throw e;
    }
  },
);
