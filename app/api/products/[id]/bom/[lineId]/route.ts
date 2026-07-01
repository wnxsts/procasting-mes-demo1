import { NextResponse, type NextRequest } from "next/server";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { deleteBomLine, BomError } from "@/lib/services/bom.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string; lineId: string }> };

// DELETE a BOM line. [TECHNOLOGIST, ADMIN]
export const DELETE = withRole<RouteCtx>(["TECHNOLOGIST", "ADMIN"])(
  async (_req: NextRequest, auth, ctx): Promise<NextResponse> => {
    const { lineId } = await ctx.params;
    try {
      const res = await deleteBomLine(lineId, auth.userId);
      return ok(res);
    } catch (e) {
      if (e instanceof BomError) {
        return fail(404, e.code, e.message);
      }
      throw e;
    }
  },
);
