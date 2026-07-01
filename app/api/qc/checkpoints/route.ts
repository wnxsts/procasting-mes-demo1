import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withRole } from "@/lib/auth/guards";
import { okList, ok, fail } from "@/lib/http";

export const runtime = "nodejs";

/**
 * GET /api/qc/checkpoints?workCenterId= — list QC checkpoints (optionally
 * scoped to a work center). [TECHNOLOGIST, ADMIN]
 */
export const GET = withRole(["TECHNOLOGIST", "ADMIN"])(
  async (req: NextRequest) => {
    const workCenterId = req.nextUrl.searchParams.get("workCenterId")?.trim();

    const rows = await prisma.qcCheckpoint.findMany({
      where: workCenterId ? { workCenterId } : {},
      orderBy: { createdAt: "asc" },
      include: {
        workCenter: { select: { id: true, name: true, kind: true } },
      },
    });

    const data = rows.map((c) => ({
      id: c.id,
      name: c.name,
      isMandatory: c.isMandatory,
      checklistTemplate: c.checklistTemplate,
      workCenter: c.workCenter,
      createdAt: c.createdAt,
    }));

    return okList(data);
  },
);

// ------------------------------- POST (create) -------------------------------

const createSchema = z.object({
  workCenterId: z.string().min(1),
  name: z.string().min(1),
  isMandatory: z.boolean().optional(),
  checklistTemplate: z.unknown().optional(),
});

export const POST = withRole(["TECHNOLOGIST", "ADMIN"])(
  async (req: NextRequest): Promise<NextResponse> => {
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат чекпойнта", {
        issues: parsed.error.issues,
      });
    }
    const d = parsed.data;

    const checkpoint = await prisma.qcCheckpoint.create({
      data: {
        workCenterId: d.workCenterId,
        name: d.name,
        isMandatory: d.isMandatory ?? true,
        checklistTemplate: (d.checklistTemplate ?? {}) as Prisma.InputJsonValue,
      },
    });

    return ok(checkpoint, undefined, { status: 201 });
  },
);
