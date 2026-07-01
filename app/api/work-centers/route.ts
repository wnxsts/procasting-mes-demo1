import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withAuth } from "@/lib/auth/guards";
import { okList } from "@/lib/http";

export const runtime = "nodejs";

/**
 * GET /api/work-centers — work centers (участки) for assignment/filter selects.
 * Returns {id, name, kind, nominalCapacityMinPerDay}.
 */
export const GET = withAuth(async (_req: NextRequest) => {
  const rows = await prisma.workCenter.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      kind: true,
      nominalCapacityMinPerDay: true,
    },
  });

  return okList(rows, rows.length);
});
