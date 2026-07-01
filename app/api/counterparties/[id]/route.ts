import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { CounterpartyKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { logAudit } from "@/lib/services/audit.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

const KINDS: CounterpartyKind[] = ["TOO", "IP", "INDIVIDUAL"];

const patchSchema = z.object({
  kind: z.enum(KINDS as [CounterpartyKind, ...CounterpartyKind[]]).optional(),
  name: z.string().min(1).optional(),
  bin: z.string().nullable().optional(),
  address: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  contactPerson: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
  isActive: z.boolean().optional(),
});

export const PATCH = withRole<RouteCtx>(["MANAGER", "ADMIN"])(
  async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const parsed = patchSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат запроса");
    }
    const d = parsed.data;

    const before = await prisma.counterparty.findUnique({ where: { id } });
    if (!before) {
      return fail(404, "NOT_FOUND", "Контрагент не найден");
    }

    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.counterparty.update({
        where: { id },
        data: {
          ...(d.kind !== undefined ? { kind: d.kind } : {}),
          ...(d.name !== undefined ? { name: d.name } : {}),
          ...(d.bin !== undefined ? { bin: d.bin } : {}),
          ...(d.address !== undefined ? { address: d.address } : {}),
          ...(d.phone !== undefined ? { phone: d.phone } : {}),
          ...(d.email !== undefined ? { email: d.email } : {}),
          ...(d.contactPerson !== undefined ? { contactPerson: d.contactPerson } : {}),
          ...(d.note !== undefined ? { note: d.note } : {}),
          ...(d.isActive !== undefined ? { isActive: d.isActive } : {}),
        },
      });
      await logAudit(tx, {
        actorId: auth.userId,
        action: "COUNTERPARTY_UPDATE",
        entity: "Counterparty",
        entityId: id,
        diff: { after: d },
      });
      return row;
    });

    return ok(updated);
  },
);
