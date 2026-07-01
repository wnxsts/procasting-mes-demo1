import { NextResponse, type NextRequest } from "next/server";
import type { PassportStatus } from "@prisma/client";
import { withAuth } from "@/lib/auth/guards";
import { okList } from "@/lib/http";
import { listPassports } from "@/lib/services/passport.service";

export const runtime = "nodejs";

const STATUSES = ["ACTIVE", "REWORK", "SCRAPPED"] as const;

/**
 * GET /api/passports?uid&orderItemId&status&page — passport registry.
 * Any authenticated user may read the traceability registry.
 */
export const GET = withAuth(async (req: NextRequest): Promise<NextResponse> => {
  const sp = req.nextUrl.searchParams;
  const uid = sp.get("uid")?.trim() || undefined;
  const orderItemId = sp.get("orderItemId")?.trim() || undefined;
  const statusRaw = sp.get("status")?.trim();
  const status =
    statusRaw && (STATUSES as readonly string[]).includes(statusRaw)
      ? (statusRaw as PassportStatus)
      : undefined;
  const page = Number(sp.get("page")) || 1;

  const { rows, total } = await listPassports({
    uid,
    orderItemId,
    status,
    page,
  });
  return okList(rows, total);
});
