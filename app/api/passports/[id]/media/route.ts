import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { withAuth, withRole } from "@/lib/auth/guards";
import { ok, okList, fail } from "@/lib/http";
import {
  attachMedia,
  listMedia,
  PassportServiceError,
} from "@/lib/services/passport.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

const MEDIA_KINDS = ["INCOMING", "STAGE", "WELD_MACRO", "QC", "CERT"] as const;

// ------------------------------- GET (list) -------------------------------

export const GET = withAuth<RouteCtx>(
  async (_req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const media = await listMedia(id);
    const rows = media.map((m) => ({
      id: m.id,
      kind: m.kind,
      url: m.url,
      caption: m.caption,
      uploadedBy: m.uploadedBy?.fullName ?? null,
      createdAt: m.createdAt,
    }));
    return okList(rows, rows.length);
  },
);

// ------------------------------- POST (attach) -------------------------------

const bodySchema = z.object({
  kind: z.enum(MEDIA_KINDS),
  url: z.string().min(1),
  caption: z.string().nullable().optional(),
});

/**
 * POST /api/passports/:id/media — attach a photo / certificate.
 * url may be a data URL (from a file input) or an external URL. Real object
 * storage (MinIO/S3) is deferred infra — TODO.
 * [OPERATOR, QC, TECHNOLOGIST, ADMIN]
 */
export const POST = withRole<RouteCtx>([
  "OPERATOR",
  "QC",
  "TECHNOLOGIST",
  "ADMIN",
])(async (req: NextRequest, auth, ctx): Promise<NextResponse> => {
  const { id } = await ctx.params;
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail(400, "INVALID_BODY", "Неверный формат медиа");
  }
  try {
    const media = await attachMedia(id, {
      kind: parsed.data.kind,
      url: parsed.data.url,
      caption: parsed.data.caption ?? null,
      uploadedById: auth.userId,
    });
    return ok(media, undefined, { status: 201 });
  } catch (e) {
    if (e instanceof PassportServiceError) {
      if (e.code === "PASSPORT_NOT_FOUND") return fail(404, e.code, e.message);
      if (e.code === "INVALID_INPUT") return fail(400, e.code, e.message);
    }
    throw e;
  }
});
