import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAuth, withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { logAudit } from "@/lib/services/audit.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

// ------------------------------- GET (detail) -------------------------------

export const GET = withAuth<RouteCtx>(
  async (_req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        counterparty: true,
        manager: { select: { id: true, fullName: true, role: true } },
        items: {
          include: {
            product: { select: { id: true, code: true, name: true, unit: true } },
          },
          orderBy: { createdAt: "asc" },
        },
        statusLogs: {
          orderBy: { createdAt: "desc" },
          include: { changedBy: { select: { id: true, fullName: true } } },
        },
      },
    });
    if (!order) {
      return fail(404, "NOT_FOUND", "Заказ не найден");
    }

    const data = {
      ...order,
      vatRate: Number(order.vatRate),
      items: order.items.map((it) => ({
        ...it,
        unitPrice: Number(it.unitPrice),
        amount: Number(it.amount),
      })),
    };
    return ok(data);
  },
);

// ------------------------------- PATCH (partial) -------------------------------

const patchSchema = z.object({
  counterpartyId: z.string().min(1).optional(),
  managerId: z.string().min(1).optional(),
  deadline: z.coerce.date().optional(),
  currency: z.string().optional(),
  vatRate: z.number().optional(),
  note: z.string().nullable().optional(),
});

export const PATCH = withRole<RouteCtx>(["MANAGER", "ADMIN"])(
  async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const parsed = patchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат запроса");
    }
    const d = parsed.data;

    // Capture old state BEFORE the update for the audit diff.
    const before = await prisma.order.findUnique({
      where: { id },
      select: {
        counterpartyId: true,
        managerId: true,
        deadline: true,
        currency: true,
        vatRate: true,
        note: true,
      },
    });
    if (!before) {
      return fail(404, "NOT_FOUND", "Заказ не найден");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.order.update({
        where: { id },
        data: {
          ...(d.counterpartyId !== undefined ? { counterpartyId: d.counterpartyId } : {}),
          ...(d.managerId !== undefined ? { managerId: d.managerId } : {}),
          ...(d.deadline !== undefined ? { deadline: d.deadline } : {}),
          ...(d.currency !== undefined ? { currency: d.currency } : {}),
          ...(d.vatRate !== undefined ? { vatRate: d.vatRate } : {}),
          ...(d.note !== undefined ? { note: d.note } : {}),
        },
      });
      await logAudit(tx, {
        actorId: auth.userId,
        action: "ORDER_UPDATE",
        entity: "Order",
        entityId: id,
        diff: {
          before: { ...before, vatRate: Number(before.vatRate) },
          after: d,
        },
      });
      return row;
    });

    return ok({ ...updated, vatRate: Number(updated.vatRate) });
  },
);
