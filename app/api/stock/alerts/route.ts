import { type NextRequest } from "next/server";
import { withRole } from "@/lib/auth/guards";
import { okList } from "@/lib/http";
import { lowStockAlerts } from "@/lib/services/stock.service";

export const runtime = "nodejs";

// Low-stock alerts (Σ available < minQty). [WAREHOUSE, DIRECTOR, ADMIN]
export const GET = withRole(["WAREHOUSE", "DIRECTOR", "ADMIN"])(
  async (_req: NextRequest) => {
    const alerts = await lowStockAlerts();
    return okList(alerts, alerts.length);
  },
);
