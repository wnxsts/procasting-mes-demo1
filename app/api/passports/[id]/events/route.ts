import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { appendEvent, PassportServiceError } from "@/lib/services/passport.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  eventType: z.string().min(1),
  taskId: z.string().nullable().optional(),
  workCenter: z.string().nullable().optional(),
  operatorName: z.string().nullable().optional(),
  machineInvNo: z.string().nullable().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
});

/**
 * POST /api/passports/:id/events — append an operation event (append-only).
 * [OPERATOR, QC, TECHNOLOGIST, ADMIN]
 */
export const POST = withRole<RouteCtx>([
  "OPERATOR",
  "QC",
  "TECHNOLOGIST",
  "ADMIN",
])(async (req: NextRequest, _auth, ctx): Promise<NextResponse> => {
  const { id } = await ctx.params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail(400, "INVALID_BODY", "Неверный формат события");
  }
  try {
    const event = await prisma.$transaction(async (tx) => {
      const passport = await tx.productPassport.findUnique({
        where: { id },
        select: { id: true },
      });
      if (!passport) {
        throw new PassportServiceError("PASSPORT_NOT_FOUND", "Паспорт не найден");
      }
      return appendEvent(tx, id, {
        eventType: parsed.data.eventType,
        taskId: parsed.data.taskId ?? null,
        workCenter: parsed.data.workCenter ?? null,
        operatorName: parsed.data.operatorName ?? null,
        machineInvNo: parsed.data.machineInvNo ?? null,
        params: parsed.data.params as Prisma.InputJsonValue | undefined,
      });
    });
    return ok(event, undefined, { status: 201 });
  } catch (e) {
    if (e instanceof PassportServiceError && e.code === "PASSPORT_NOT_FOUND") {
      return fail(404, e.code, e.message);
    }
    throw e;
  }
});
