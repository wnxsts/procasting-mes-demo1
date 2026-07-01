import type { NextRequest } from "next/server";
import type { DefectType, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withRole } from "@/lib/auth/guards";
import { okList } from "@/lib/http";

export const runtime = "nodejs";

const DEFECT_TYPES: DefectType[] = [
  "DIMENSIONAL",
  "WELD",
  "SURFACE",
  "MATERIAL",
  "ASSEMBLY",
  "DOCUMENTATION",
  "OTHER",
];

/**
 * GET /api/defects?type=&from=&to= — defect registry, filterable by type and
 * createdAt range. [QC, DIRECTOR, ADMIN]
 */
export const GET = withRole(["QC", "DIRECTOR", "ADMIN"])(
  async (req: NextRequest) => {
    const sp = req.nextUrl.searchParams;
    const type = sp.get("type")?.trim();
    const from = sp.get("from")?.trim();
    const to = sp.get("to")?.trim();

    const where: Prisma.DefectWhereInput = {};
    if (type && (DEFECT_TYPES as string[]).includes(type)) {
      where.type = type as DefectType;
    }

    const createdAt: Prisma.DateTimeFilter = {};
    if (from) {
      const d = new Date(from);
      if (!Number.isNaN(d.getTime())) createdAt.gte = d;
    }
    if (to) {
      const d = new Date(to);
      if (!Number.isNaN(d.getTime())) createdAt.lte = d;
    }
    if (createdAt.gte || createdAt.lte) {
      where.createdAt = createdAt;
    }

    const rows = await prisma.defect.findMany({
      where,
      orderBy: { createdAt: "desc" },
      include: {
        inspection: {
          select: {
            id: true,
            result: true,
            task: {
              select: {
                id: true,
                workCenter: { select: { id: true, name: true } },
                orderItem: {
                  select: {
                    id: true,
                    product: { select: { id: true, code: true, name: true } },
                    order: { select: { id: true, number: true } },
                  },
                },
              },
            },
          },
        },
      },
    });

    const data = rows.map((d) => ({
      id: d.id,
      type: d.type,
      description: d.description,
      severity: d.severity,
      resolvedAt: d.resolvedAt,
      createdAt: d.createdAt,
      inspection: {
        id: d.inspection.id,
        result: d.inspection.result,
        task: d.inspection.task,
      },
    }));

    return okList(data);
  },
);
