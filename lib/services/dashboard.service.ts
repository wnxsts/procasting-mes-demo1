import { prisma } from "../db";
import { Prisma } from "@prisma/client";
import type { OrderStatus, MachineStatus } from "@prisma/client";
import { machineRunningShare } from "./machine.service";

/**
 * Module 8 — Director dashboard analytics.
 *
 * Pure read aggregation over the production schema. Each method is null-safe:
 * empty data yields zeros / empty arrays, never throws. PG Decimal columns are
 * coerced through Number(); date math uses PG (NOW() - INTERVAL, ::date) so the
 * server's clock (KZT, UTC+5) is authoritative.
 *
 * getRevenue() is a SEPARATE method so it can be gated independently — financial
 * revenue is DIRECTOR/ADMIN-only (lesson #54: gate the GET, not just the UID).
 */

// ----------------------------- Operational -----------------------------------

export interface StatusBucket {
  status: OrderStatus;
  count: number;
}

export interface OverdueOrder {
  id: string;
  number: string;
  status: OrderStatus;
  deadline: string;
  counterpartyName: string;
  amount: number;
}

export interface WorkCenterLoad {
  workCenterId: string;
  name: string;
  kind: string;
  nominalCapacityMinPerDay: number;
  normMinutes: number;
  actualMinutes: number;
  activeTasks: number;
  loadPct: number;
}

export interface MachineOee {
  machineId: string;
  name: string;
  inventoryNo: string;
  status: MachineStatus;
  runningPct: number;
}

export interface StaffProductivity {
  assigneeId: string;
  fullName: string;
  doneTasks: number;
  normMinutes: number;
  actualMinutes: number;
  efficiencyPct: number;
}

export interface DefectTrendPoint {
  day: string;
  inspections: number;
  defects: number;
  defectRatePct: number;
}

export interface OperationalDashboard {
  ordersInWork: {
    total: number;
    byStatus: StatusBucket[];
  };
  overdue: {
    count: number;
    amount: number;
    orders: OverdueOrder[];
  };
  workCenterLoad: WorkCenterLoad[];
  machineOee: MachineOee[];
  staffProductivity: StaffProductivity[];
  defectRate: {
    last30Days: DefectTrendPoint[];
    overallPct: number;
  };
}

// Order statuses considered "in work" for the ops donut (everything not a
// terminal/closed state). Kept explicit so a new enum member fails the type.
const ACTIVE_ORDER_STATUSES: OrderStatus[] = [
  "NEW",
  "IN_WORK",
  "PRODUCTION",
  "QC",
  "READY",
  "PARTIALLY_SHIPPED",
  "ON_HOLD",
];

function num(value: Prisma.Decimal | number | bigint | null | undefined): number {
  if (value == null) return 0;
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  return Number(value);
}

export async function getOperational(): Promise<OperationalDashboard> {
  // Machine OEE window: trailing 7 days, so the "Загруженность станков" widget
  // reflects recent availability rather than the instantaneous status.
  const oeeTo = new Date();
  const oeeFrom = new Date(oeeTo.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [
    statusGroups,
    overdueRows,
    wcLoadRows,
    machineRows,
    runningShare,
    staffRows,
    defectTrendRows,
  ] = await Promise.all([
    ordersByStatus(),
    overdueOrders(),
    workCenterLoad(),
    machinesWithStatus(),
    machineRunningShare(oeeFrom, oeeTo),
    staffProductivity(),
    defectTrend(),
  ]);

  const byStatus: StatusBucket[] = statusGroups
    .filter((g) => ACTIVE_ORDER_STATUSES.includes(g.status))
    .map((g) => ({ status: g.status, count: g._count._all }));
  const totalInWork = byStatus.reduce((s, b) => s + b.count, 0);

  const overdueAmount = overdueRows.reduce((s, o) => s + o.amount, 0);

  // Machine OEE — real RUNNING share over the trailing window, computed from
  // MachineDowntime (= Availability): (fund − Σ downtime) / fund. A machine with
  // no recorded downtime in the window is treated as fully available (100%).
  // Returns an empty list when no machines exist — never throws.
  const machineOee: MachineOee[] = machineRows.map((m) => {
    const runningPct = runningShare.has(m.id)
      ? (runningShare.get(m.id) as number)
      : 100;
    return {
      machineId: m.id,
      name: m.name,
      inventoryNo: m.inventoryNo,
      status: m.status,
      runningPct,
    };
  });

  const totalInspections = defectTrendRows.reduce(
    (s, r) => s + r.inspections,
    0,
  );
  const totalDefects = defectTrendRows.reduce((s, r) => s + r.defects, 0);
  const overallPct =
    totalInspections > 0
      ? round1((totalDefects / totalInspections) * 100)
      : 0;

  return {
    ordersInWork: { total: totalInWork, byStatus },
    overdue: {
      count: overdueRows.length,
      amount: round2(overdueAmount),
      orders: overdueRows,
    },
    workCenterLoad: wcLoadRows,
    machineOee,
    staffProductivity: staffRows,
    defectRate: { last30Days: defectTrendRows, overallPct },
  };
}

// orders distribution by status (donut)
async function ordersByStatus() {
  return prisma.order.groupBy({
    by: ["status"],
    where: { cancelledAt: null },
    _count: { _all: true },
  });
}

// overdue: deadline < now and not shipped/cancelled. Critical widget.
async function overdueOrders(): Promise<OverdueOrder[]> {
  const rows = await prisma.order.findMany({
    where: {
      deadline: { lt: new Date() },
      status: { notIn: ["SHIPPED", "CANCELLED"] },
    },
    select: {
      id: true,
      number: true,
      status: true,
      deadline: true,
      counterparty: { select: { name: true } },
      items: { select: { amount: true } },
    },
    orderBy: { deadline: "asc" },
    take: 200,
  });
  return rows.map((o) => ({
    id: o.id,
    number: o.number,
    status: o.status,
    deadline: o.deadline.toISOString(),
    counterpartyName: o.counterparty.name,
    amount: round2(o.items.reduce((s, it) => s + num(it.amount), 0)),
  }));
}

// work center load: active tasks' norm/actual minutes vs nominal capacity.
async function workCenterLoad(): Promise<WorkCenterLoad[]> {
  const centers = await prisma.workCenter.findMany({
    select: {
      id: true,
      name: true,
      kind: true,
      nominalCapacityMinPerDay: true,
    },
    orderBy: { name: "asc" },
  });

  const grouped = await prisma.productionTask.groupBy({
    by: ["workCenterId"],
    where: { status: { in: ["RESERVED", "IN_PROGRESS", "QC_HOLD", "REWORK"] } },
    _sum: { normMinutes: true, actualMinutes: true },
    _count: { _all: true },
  });
  const byWc = new Map<string, (typeof grouped)[number]>();
  grouped.forEach((g) => byWc.set(g.workCenterId, g));

  return centers.map((c) => {
    const g = byWc.get(c.id);
    const normMinutes = num(g?._sum.normMinutes ?? 0);
    const actualMinutes = num(g?._sum.actualMinutes ?? 0);
    const nominal = c.nominalCapacityMinPerDay || 0;
    return {
      workCenterId: c.id,
      name: c.name,
      kind: c.kind,
      nominalCapacityMinPerDay: nominal,
      normMinutes,
      actualMinutes,
      activeTasks: g?._count._all ?? 0,
      loadPct: nominal > 0 ? round1((normMinutes / nominal) * 100) : 0,
    };
  });
}

async function machinesWithStatus() {
  return prisma.machine.findMany({
    select: { id: true, name: true, inventoryNo: true, status: true },
    orderBy: { name: "asc" },
  });
}

// staff productivity: Σ norm vs Σ actual minutes of DONE tasks per assignee.
async function staffProductivity(): Promise<StaffProductivity[]> {
  const grouped = await prisma.productionTask.groupBy({
    by: ["assigneeId"],
    where: { status: "DONE", assigneeId: { not: null } },
    _sum: { normMinutes: true, actualMinutes: true },
    _count: { _all: true },
  });
  if (grouped.length === 0) return [];

  const ids = grouped
    .map((g) => g.assigneeId)
    .filter((id): id is string => id != null);
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, fullName: true },
  });
  const nameById = new Map(users.map((u) => [u.id, u.fullName]));

  return grouped
    .filter((g): g is typeof g & { assigneeId: string } => g.assigneeId != null)
    .map((g) => {
      const normMinutes = num(g._sum.normMinutes ?? 0);
      const actualMinutes = num(g._sum.actualMinutes ?? 0);
      return {
        assigneeId: g.assigneeId,
        fullName: nameById.get(g.assigneeId) ?? "—",
        doneTasks: g._count._all,
        normMinutes,
        actualMinutes,
        // norm / actual: >100% means faster than norm. Guard div-by-zero.
        efficiencyPct:
          actualMinutes > 0 ? round1((normMinutes / actualMinutes) * 100) : 0,
      };
    })
    .sort((a, b) => b.normMinutes - a.normMinutes);
}

// defect rate trend: defects vs passed-QC inspections per day, last 30 days.
async function defectTrend(): Promise<DefectTrendPoint[]> {
  const rows = await prisma.$queryRaw<
    { day: Date; inspections: bigint; defects: bigint }[]
  >`
    WITH days AS (
      SELECT generate_series(
        (NOW() - INTERVAL '29 days')::date,
        NOW()::date,
        INTERVAL '1 day'
      )::date AS day
    ),
    insp AS (
      SELECT "createdAt"::date AS day, COUNT(*)::bigint AS cnt
      FROM "QcInspection"
      WHERE "result" IS NOT NULL
        AND "createdAt" >= (NOW() - INTERVAL '29 days')::date
      GROUP BY 1
    ),
    def AS (
      SELECT "createdAt"::date AS day, COUNT(*)::bigint AS cnt
      FROM "Defect"
      WHERE "createdAt" >= (NOW() - INTERVAL '29 days')::date
      GROUP BY 1
    )
    SELECT
      d.day AS day,
      COALESCE(insp.cnt, 0) AS inspections,
      COALESCE(def.cnt, 0) AS defects
    FROM days d
    LEFT JOIN insp ON insp.day = d.day
    LEFT JOIN def ON def.day = d.day
    ORDER BY d.day ASC
  `;

  return rows.map((r) => {
    const inspections = Number(r.inspections);
    const defects = Number(r.defects);
    return {
      day: toDayString(r.day),
      inspections,
      defects,
      defectRatePct:
        inspections > 0 ? round1((defects / inspections) * 100) : 0,
    };
  });
}

// ------------------------------- Revenue -------------------------------------
// SEPARATE method — DIRECTOR/ADMIN-only at the route layer (lesson #54).

export type RevenueGranularity = "day" | "month";

export interface RevenuePoint {
  period: string; // YYYY-MM-DD (day) or YYYY-MM (month)
  revenue: number; // period revenue
  cumulative: number; // running total
}

export interface RevenueDashboard {
  granularity: RevenueGranularity;
  from: string;
  to: string;
  currency: string;
  total: number;
  points: RevenuePoint[];
}

export interface RevenueParams {
  granularity?: RevenueGranularity;
  from?: Date;
  to?: Date;
}

/**
 * Cumulative revenue: Σ(shippedQty * unitPrice) over OrderItems whose order is
 * SHIPPED / PARTIALLY_SHIPPED, bucketed by shipment day or month. Cumulative
 * curve is built in JS over the ordered buckets.
 *
 * Revenue is recognised at the shipment date (Shipment.shippedAt) so the curve
 * reflects realised, not booked, money.
 */
export async function getRevenue(
  params: RevenueParams = {},
): Promise<RevenueDashboard> {
  const granularity: RevenueGranularity = params.granularity ?? "month";
  const to = params.to ?? new Date();
  // Default window: 12 months back (month) or 90 days (day).
  const from =
    params.from ??
    (granularity === "month"
      ? new Date(to.getFullYear(), to.getMonth() - 11, 1)
      : new Date(to.getTime() - 89 * 24 * 60 * 60 * 1000));

  const trunc = granularity === "month" ? "month" : "day";

  // Recognise revenue per shipped line: shipped qty at the order item's unit
  // price, dated by the shipment it belongs to. PARTIALLY_SHIPPED orders count
  // the qty that actually left on each shipment.
  const rows = await prisma.$queryRaw<
    { period: Date; revenue: Prisma.Decimal | null }[]
  >`
    SELECT
      date_trunc(${trunc}, s."shippedAt")::date AS period,
      COALESCE(SUM(si."qty" * oi."unitPrice"), 0) AS revenue
    FROM "ShipmentItem" si
    JOIN "Shipment" s ON s."id" = si."shipmentId"
    JOIN "Order" o ON o."id" = s."orderId"
    JOIN "OrderItem" oi ON oi."id" = si."orderItemId"
    WHERE o."status" IN ('SHIPPED', 'PARTIALLY_SHIPPED')
      AND s."shippedAt" >= ${from}
      AND s."shippedAt" <= ${to}
    GROUP BY 1
    ORDER BY 1 ASC
  `;

  let cumulative = 0;
  const points: RevenuePoint[] = rows.map((r) => {
    const revenue = round2(num(r.revenue));
    cumulative = round2(cumulative + revenue);
    return {
      period:
        granularity === "month"
          ? toMonthString(r.period)
          : toDayString(r.period),
      revenue,
      cumulative,
    };
  });

  return {
    granularity,
    from: from.toISOString(),
    to: to.toISOString(),
    currency: "KZT",
    total: cumulative,
    points,
  };
}

// ------------------------------- helpers -------------------------------------

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
function toDayString(d: Date): string {
  return d.toISOString().slice(0, 10); // YYYY-MM-DD
}
function toMonthString(d: Date): string {
  return d.toISOString().slice(0, 7); // YYYY-MM
}
