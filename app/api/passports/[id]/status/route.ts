import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { setStatus, PassportServiceError } from "@/lib/services/passport.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  status: z.enum(["ACTIVE", "REWORK", "SCRAPPED"]),
});

/**
 * PATCH /api/passports/:id/status — ACTIVE / REWORK / SCRAPPED. Scrapping never
 * deletes the passport (defect traceability is preserved).
 * [QC, TECHNOLOGIST, ADMIN]
 */
export const PATCH = withRole<RouteCtx>([
  "QC",
  "TECHNOLOGIST",
  "ADMIN",
])(async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
  const { id } = await ctx.params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail(400, "INVALID_BODY", "Неверный статус паспорта");
  }
  try {
    const updated = await setStatus(id, parsed.data.status, auth.userId);
    return ok(updated);
  } catch (e) {
    if (e instanceof PassportServiceError && e.code === "PASSPORT_NOT_FOUND") {
      return fail(404, e.code, e.message);
    }
    throw e;
  }
});
