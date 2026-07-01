import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Prisma, CounterpartyKind } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withAuth, withRole } from "@/lib/auth/guards";
import { okList, ok, fail } from "@/lib/http";
import { logAudit } from "@/lib/services/audit.service";

export const runtime = "nodejs";

const KINDS: CounterpartyKind[] = ["TOO", "IP", "INDIVIDUAL"];

// ------------------------------- GET (list) -------------------------------

export const GET = withAuth(async (req: NextRequest) => {
  const q = req.nextUrl.searchParams.get("q")?.trim();
  const where: Prisma.CounterpartyWhereInput = {};
  if (q) {
    where.OR = [
      { name: { contains: q, mode: "insensitive" } },
      { bin: { contains: q, mode: "insensitive" } },
    ];
  }
  const rows = await prisma.counterparty.findMany({
    where,
    orderBy: { name: "asc" },
  });
  return okList(rows, rows.length);
});

// ------------------------------- POST (create) -------------------------------

const createSchema = z.object({
  kind: z.enum(KINDS as [CounterpartyKind, ...CounterpartyKind[]]),
  name: z.string().min(1),
  bin: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.string().optional().nullable(),
  contactPerson: z.string().optional().nullable(),
  note: z.string().optional().nullable(),
});

export const POST = withRole(["MANAGER", "ADMIN"])(
  async (req: NextRequest, auth): Promise<NextResponse> => {
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат контрагента");
    }
    const d = parsed.data;
    const row = await prisma.$transaction(async (tx) => {
      const created = await tx.counterparty.create({
        data: {
          kind: d.kind,
          name: d.name,
          bin: d.bin ?? null,
          address: d.address ?? null,
          phone: d.phone ?? null,
          email: d.email ?? null,
          contactPerson: d.contactPerson ?? null,
          note: d.note ?? null,
        },
      });
      await logAudit(tx, {
        actorId: auth.userId,
        action: "COUNTERPARTY_CREATE",
        entity: "Counterparty",
        entityId: created.id,
        diff: { name: created.name },
      });
      return created;
    });
    return ok(row, undefined, { status: 201 });
  },
);
