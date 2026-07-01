import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import type { DefectType, QcResult } from "@prisma/client";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { closeInspection, QcServiceError } from "@/lib/services/qc.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

const QC_RESULTS: QcResult[] = [
  "PASS",
  "FAIL_REWORK",
  "FAIL_SCRAP",
  "CONDITIONAL",
];

const DEFECT_TYPES: DefectType[] = [
  "DIMENSIONAL",
  "WELD",
  "SURFACE",
  "MATERIAL",
  "ASSEMBLY",
  "DOCUMENTATION",
  "OTHER",
];

const defectSchema = z.object({
  type: z.enum(DEFECT_TYPES as [DefectType, ...DefectType[]]),
  description: z.string().min(1),
  severity: z.string().optional().nullable(),
});

const bodySchema = z.object({
  measurements: z.unknown().optional(),
  result: z.enum(QC_RESULTS as [QcResult, ...QcResult[]]),
  defects: z.array(defectSchema).optional(),
  photoUrls: z.array(z.string().min(1)).optional(),
});

/**
 * PATCH /api/inspections/[id] — close an inspection with a verdict.
 * Maps QC_GATE / FSM errors: PHOTO_REQUIRED→422, INVALID_TRANSITION→409. [QC]
 */
export const PATCH = withRole<RouteCtx>(["QC"])(
  async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const parsed = bodySchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат запроса", {
        issues: parsed.error.issues,
      });
    }
    const d = parsed.data;

    try {
      const inspection = await closeInspection({
        inspectionId: id,
        inspectorId: auth.userId,
        measurements: (d.measurements ?? {}) as Prisma.InputJsonValue,
        result: d.result,
        defects: d.defects?.map((df) => ({
          type: df.type,
          description: df.description,
          severity: df.severity ?? null,
        })),
        photoUrls: d.photoUrls,
      });
      return ok(inspection);
    } catch (e) {
      if (e instanceof QcServiceError) {
        if (e.code === "INSPECTION_NOT_FOUND") {
          return fail(404, e.code, e.message);
        }
        if (e.code === "PHOTO_REQUIRED") {
          return fail(422, e.code, e.message);
        }
        if (e.code === "INVALID_TRANSITION") {
          return fail(409, e.code, e.message);
        }
        if (e.code === "TASK_NOT_IN_QC_HOLD") {
          return fail(409, e.code, e.message);
        }
        return fail(400, e.code, e.message);
      }
      throw e;
    }
  },
);
