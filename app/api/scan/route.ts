import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { resolveScan } from "@/lib/services/task.service";

export const runtime = "nodejs";

const bodySchema = z.object({
  code: z.string().min(1),
});

/**
 * POST /api/scan — resolve a scanned/typed code (passport uid / order number /
 * task id) for the shop-floor terminal.
 * [OPERATOR, QC, WAREHOUSE, TECHNOLOGIST, ADMIN]
 */
export const POST = withRole(
  ["OPERATOR", "QC", "WAREHOUSE", "TECHNOLOGIST", "ADMIN"],
)(async (req: NextRequest): Promise<NextResponse> => {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail(400, "INVALID_BODY", "Неверный формат запроса");
  }

  const result = await resolveScan(parsed.data.code);
  if (result.type === "UNKNOWN") {
    return fail(404, "SCAN_NOT_FOUND", "Код не распознан");
  }
  return ok(result);
});
