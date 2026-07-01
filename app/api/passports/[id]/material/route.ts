import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { linkMaterial, PassportServiceError } from "@/lib/services/passport.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  stockBatchId: z.string().nullable().optional(),
  materialGrade: z.string().nullable().optional(),
  materialHeatNo: z.string().nullable().optional(),
});

/**
 * POST /api/passports/:id/material — link the passport to a stock batch / heat /
 * certificate for raw-material traceability. [WAREHOUSE, TECHNOLOGIST, ADMIN]
 */
export const POST = withRole<RouteCtx>([
  "WAREHOUSE",
  "TECHNOLOGIST",
  "ADMIN",
])(async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
  const { id } = await ctx.params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail(400, "INVALID_BODY", "Неверный формат привязки материала");
  }
  try {
    const updated = await linkMaterial(id, {
      stockBatchId: parsed.data.stockBatchId,
      materialGrade: parsed.data.materialGrade,
      materialHeatNo: parsed.data.materialHeatNo,
      actorId: auth.userId,
    });
    return ok(updated);
  } catch (e) {
    if (e instanceof PassportServiceError) {
      if (e.code === "PASSPORT_NOT_FOUND") return fail(404, e.code, e.message);
      if (e.code === "BATCH_NOT_FOUND") return fail(404, e.code, e.message);
    }
    throw e;
  }
});
