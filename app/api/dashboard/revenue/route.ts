import type { NextRequest } from "next/server";
import { z } from "zod";
import { withRole } from "@/lib/auth/guards";
import { ok, fail } from "@/lib/http";
import { getRevenue } from "@/lib/services/dashboard.service";

/**
 * GET /api/dashboard/revenue
 * Cumulative realised revenue curve. STRICTLY DIRECTOR/ADMIN — financials must
 * be gated on the GET itself, never only in the UI (lesson #54).
 */

const querySchema = z.object({
  granularity: z.enum(["day", "month"]).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
});

export const GET = withRole(["DIRECTOR", "ADMIN"])(
  async (req: NextRequest) => {
    const url = new URL(req.url);
    const parsed = querySchema.safeParse({
      granularity: url.searchParams.get("granularity") ?? undefined,
      from: url.searchParams.get("from") ?? undefined,
      to: url.searchParams.get("to") ?? undefined,
    });
    if (!parsed.success) {
      return fail(400, "BAD_REQUEST", "Некорректные параметры периода");
    }

    const data = await getRevenue({
      granularity: parsed.data.granularity,
      from: parsed.data.from,
      to: parsed.data.to,
    });
    return ok(data);
  },
);
