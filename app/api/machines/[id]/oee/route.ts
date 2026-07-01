import { NextResponse, type NextRequest } from "next/server";
import { withAuth } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { getOee, MachineError } from "@/lib/services/machine.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

/**
 * GET /api/machines/:id/oee?from=&to= — OEE for the period.
 * Returns A/P/Q components, the OEE product, classified downtimes and the count
 * of completed operations. Null-safe (no data → zeros, never throws).
 */
export const GET = withAuth<RouteCtx>(
  async (req: NextRequest, _auth, ctx): Promise<NextResponse> => {
    const { id } = await ctx.params;
    const fromParam = req.nextUrl.searchParams.get("from")?.trim();
    const toParam = req.nextUrl.searchParams.get("to")?.trim();

    const from = parseDate(fromParam);
    const to = parseDate(toParam);

    try {
      const oee = await getOee(id, { from, to });
      return ok(oee);
    } catch (e) {
      if (e instanceof MachineError) {
        const status = e.code === "NOT_FOUND" ? 404 : 400;
        return fail(status, e.code, e.message);
      }
      throw e;
    }
  },
);

function parseDate(input: string | undefined): Date | undefined {
  if (!input) return undefined;
  const d = new Date(input);
  return Number.isNaN(d.getTime()) ? undefined : d;
}
