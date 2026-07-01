import { withRole } from "@/lib/auth/guards";
import { ok } from "@/lib/http";
import { getOperational } from "@/lib/services/dashboard.service";

/**
 * GET /api/dashboard/operational
 * Operational director dashboard (no financials). Open to every working role
 * except a plain OPERATOR — line operators see their tasks, not org-wide KPIs.
 */
export const GET = withRole([
  "DIRECTOR",
  "MANAGER",
  "TECHNOLOGIST",
  "QC",
  "WAREHOUSE",
  "ADMIN",
])(async () => {
  const data = await getOperational();
  return ok(data);
});
