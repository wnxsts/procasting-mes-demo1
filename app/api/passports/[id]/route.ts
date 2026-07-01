import { NextResponse, type NextRequest } from "next/server";
import { withAuth } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { getByIdOrUid } from "@/lib/services/passport.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

/**
 * GET /api/passports/:id — full digital passport (traceability showcase). The
 * :id segment accepts either the passport id (cuid) or its UID, so the registry
 * (which links by UID) and id-based callers both resolve here.
 * Any authenticated user.
 */
export const GET = withAuth<RouteCtx>(
  async (_req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const passport = await getByIdOrUid(decodeURIComponent(id));
    if (!passport) {
      return fail(404, "PASSPORT_NOT_FOUND", "Паспорт не найден");
    }
    return ok(passport);
  },
);
