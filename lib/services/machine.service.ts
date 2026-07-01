import { Prisma } from "@prisma/client";
import type {
  MachineStatus,
  MachineKind,
  DowntimeReason,
} from "@prisma/client";
import { prisma } from "@/lib/db";
import { logAudit } from "@/lib/services/audit.service";

/**
 * MODULE 5 — Equipment management + OEE.
 *
 * Динамический статус станка отражается через MachineStatus и параллельную
 * запись MachineDowntime (открытый downtime = endedAt IS NULL). При переходе в
 * любой простой (IDLE / MAINTENANCE / BREAKDOWN) открываем downtime с причиной;
 * при возврате в RUNNING закрываем последний открытый downtime (endedAt = now).
 *
 * OEE = Availability × Performance × Quality. Каждый множитель безопасен к
 * пустым данным и делению на ноль — нет станков/задач/простоев → нули, не краш.
 * PG Decimal → Number(); даты считаем на сервере (KZ, UTC+5).
 */

export class MachineError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "MachineError";
    this.code = code;
  }
}

// Простой считается «простоем» (не RUNNING).
const DOWNTIME_STATUSES: MachineStatus[] = ["IDLE", "MAINTENANCE", "BREAKDOWN"];

// Дефолтная причина простоя по статусу, если оператор не указал явно.
const DEFAULT_REASON: Record<MachineStatus, DowntimeReason> = {
  RUNNING: "OTHER",
  IDLE: "OTHER",
  MAINTENANCE: "PLANNED",
  BREAKDOWN: "BREAKDOWN",
};

function num(value: Prisma.Decimal | number | bigint | null | undefined): number {
  if (value == null) return 0;
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return Number(value);
  return Number(value);
}

// ------------------------------- card CRUD -------------------------------

export interface CreateMachineInput {
  name: string;
  inventoryNo: string;
  serialNo?: string | null;
  kind: MachineKind;
  workCenterId: string;
  maintenanceIntervalHours?: number | null;
  actorId: string;
}

/** Создать карточку станка. [TECHNOLOGIST, ADMIN] */
export async function createMachine(input: CreateMachineInput) {
  const wc = await prisma.workCenter.findUnique({
    where: { id: input.workCenterId },
    select: { id: true },
  });
  if (!wc) {
    throw new MachineError("WC_NOT_FOUND", "Участок не найден");
  }

  const dup = await prisma.machine.findUnique({
    where: { inventoryNo: input.inventoryNo },
    select: { id: true },
  });
  if (dup) {
    throw new MachineError("INV_TAKEN", "Инвентарный номер уже используется");
  }

  return prisma.$transaction(async (tx) => {
    const machine = await tx.machine.create({
      data: {
        name: input.name,
        inventoryNo: input.inventoryNo,
        serialNo: input.serialNo ?? null,
        kind: input.kind,
        workCenterId: input.workCenterId,
        maintenanceIntervalHours: input.maintenanceIntervalHours ?? null,
      },
    });
    await logAudit(tx, {
      actorId: input.actorId,
      action: "MACHINE_CREATE",
      entity: "Machine",
      entityId: machine.id,
      diff: { after: { ...machine, runningHours: num(machine.runningHours) } },
    });
    return machine;
  });
}

export interface UpdateMachineInput {
  name?: string;
  serialNo?: string | null;
  kind?: MachineKind;
  workCenterId?: string;
  maintenanceIntervalHours?: number | null;
  actorId: string;
}

/** Обновить карточку станка (без смены динамического статуса). [TECHNOLOGIST, ADMIN] */
export async function updateMachine(machineId: string, input: UpdateMachineInput) {
  // Capture old state BEFORE the update for the audit diff.
  const before = await prisma.machine.findUnique({
    where: { id: machineId },
    select: {
      name: true,
      serialNo: true,
      kind: true,
      workCenterId: true,
      maintenanceIntervalHours: true,
    },
  });
  if (!before) {
    throw new MachineError("NOT_FOUND", "Станок не найден");
  }

  if (input.workCenterId !== undefined && input.workCenterId !== before.workCenterId) {
    const wc = await prisma.workCenter.findUnique({
      where: { id: input.workCenterId },
      select: { id: true },
    });
    if (!wc) {
      throw new MachineError("WC_NOT_FOUND", "Участок не найден");
    }
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.machine.update({
      where: { id: machineId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.serialNo !== undefined ? { serialNo: input.serialNo } : {}),
        ...(input.kind !== undefined ? { kind: input.kind } : {}),
        ...(input.workCenterId !== undefined ? { workCenterId: input.workCenterId } : {}),
        ...(input.maintenanceIntervalHours !== undefined
          ? { maintenanceIntervalHours: input.maintenanceIntervalHours }
          : {}),
      },
    });
    await logAudit(tx, {
      actorId: input.actorId,
      action: "MACHINE_UPDATE",
      entity: "Machine",
      entityId: machineId,
      diff: {
        before,
        after: {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.serialNo !== undefined ? { serialNo: input.serialNo } : {}),
          ...(input.kind !== undefined ? { kind: input.kind } : {}),
          ...(input.workCenterId !== undefined
            ? { workCenterId: input.workCenterId }
            : {}),
          ...(input.maintenanceIntervalHours !== undefined
            ? { maintenanceIntervalHours: input.maintenanceIntervalHours }
            : {}),
        },
      },
    });
    return updated;
  });
}

// ------------------------------- status / downtime -------------------------------

export interface SetStatusInput {
  status: MachineStatus;
  reason?: DowntimeReason | null;
  note?: string | null;
  actorId: string;
}

/**
 * Сменить динамический статус станка. При переходе в простой
 * (IDLE/MAINTENANCE/BREAKDOWN) открывает MachineDowntime с причиной; при
 * возврате в RUNNING закрывает последний открытый downtime (endedAt = now).
 * Идемпотентно: повторный тот же статус не плодит дублей.
 */
export async function setStatus(machineId: string, input: SetStatusInput) {
  const before = await prisma.machine.findUnique({
    where: { id: machineId },
    select: { id: true, status: true },
  });
  if (!before) {
    throw new MachineError("NOT_FOUND", "Станок не найден");
  }

  return prisma.$transaction(async (tx) => {
    const now = new Date();

    if (input.status === "RUNNING") {
      // Закрыть все открытые простои этого станка.
      await tx.machineDowntime.updateMany({
        where: { machineId, endedAt: null },
        data: { endedAt: now },
      });
    } else if (DOWNTIME_STATUSES.includes(input.status)) {
      const open = await tx.machineDowntime.findFirst({
        where: { machineId, endedAt: null },
        orderBy: { startedAt: "desc" },
      });
      const reason = input.reason ?? DEFAULT_REASON[input.status];
      if (!open) {
        await tx.machineDowntime.create({
          data: {
            machineId,
            reason,
            startedAt: now,
            note: input.note ?? null,
          },
        });
      } else if (input.reason && open.reason !== input.reason) {
        // Переход между видами простоя: закрыть прошлый, открыть с новой причиной.
        await tx.machineDowntime.update({
          where: { id: open.id },
          data: { endedAt: now },
        });
        await tx.machineDowntime.create({
          data: {
            machineId,
            reason: input.reason,
            startedAt: now,
            note: input.note ?? null,
          },
        });
      }
    }

    const updated = await tx.machine.update({
      where: { id: machineId },
      data: { status: input.status },
    });

    await logAudit(tx, {
      actorId: input.actorId,
      action: "MACHINE_SET_STATUS",
      entity: "Machine",
      entityId: machineId,
      diff: {
        before: { status: before.status },
        after: { status: input.status, reason: input.reason ?? null },
      },
    });

    return updated;
  });
}

export interface LogDowntimeInput {
  reason: DowntimeReason;
  startedAt?: Date;
  endedAt?: Date | null;
  note?: string | null;
  actorId: string;
}

/** Ручной учёт простоя. [TECHNOLOGIST, ADMIN] */
export async function logDowntime(machineId: string, input: LogDowntimeInput) {
  const machine = await prisma.machine.findUnique({
    where: { id: machineId },
    select: { id: true },
  });
  if (!machine) {
    throw new MachineError("NOT_FOUND", "Станок не найден");
  }

  return prisma.$transaction(async (tx) => {
    const dt = await tx.machineDowntime.create({
      data: {
        machineId,
        reason: input.reason,
        startedAt: input.startedAt ?? new Date(),
        endedAt: input.endedAt ?? null,
        note: input.note ?? null,
      },
    });
    await logAudit(tx, {
      actorId: input.actorId,
      action: "MACHINE_DOWNTIME_LOG",
      entity: "MachineDowntime",
      entityId: dt.id,
      diff: { after: { ...dt, startedAt: dt.startedAt, endedAt: dt.endedAt } },
    });
    return dt;
  });
}

/** Закрыть открытый простой вручную. [TECHNOLOGIST, ADMIN] */
export async function closeDowntime(
  machineId: string,
  downtimeId: string,
  actorId: string,
) {
  const dt = await prisma.machineDowntime.findUnique({
    where: { id: downtimeId },
    select: { id: true, machineId: true, endedAt: true },
  });
  if (!dt || dt.machineId !== machineId) {
    throw new MachineError("DT_NOT_FOUND", "Простой не найден");
  }
  if (dt.endedAt) {
    throw new MachineError("DT_CLOSED", "Простой уже закрыт");
  }

  return prisma.$transaction(async (tx) => {
    const closed = await tx.machineDowntime.update({
      where: { id: downtimeId },
      data: { endedAt: new Date() },
    });
    await logAudit(tx, {
      actorId,
      action: "MACHINE_DOWNTIME_CLOSE",
      entity: "MachineDowntime",
      entityId: downtimeId,
      diff: { after: { endedAt: closed.endedAt } },
    });
    return closed;
  });
}

// ------------------------------- maintenance (ППР) -------------------------------

export interface ScheduleMaintenanceInput {
  scheduledAt: Date;
  note?: string | null;
  actorId: string;
}

/** Запланировать ППР. [TECHNOLOGIST, ADMIN] */
export async function scheduleMaintenance(
  machineId: string,
  input: ScheduleMaintenanceInput,
) {
  const machine = await prisma.machine.findUnique({
    where: { id: machineId },
    select: { id: true },
  });
  if (!machine) {
    throw new MachineError("NOT_FOUND", "Станок не найден");
  }

  return prisma.$transaction(async (tx) => {
    const plan = await tx.maintenancePlan.create({
      data: {
        machineId,
        scheduledAt: input.scheduledAt,
        note: input.note ?? null,
      },
    });
    await logAudit(tx, {
      actorId: input.actorId,
      action: "MAINTENANCE_SCHEDULE",
      entity: "MaintenancePlan",
      entityId: plan.id,
      diff: { after: { machineId, scheduledAt: plan.scheduledAt } },
    });
    return plan;
  });
}

/** Отметить ППР выполненным + обновить Machine.lastMaintenanceAt. [TECHNOLOGIST, ADMIN] */
export async function completeMaintenance(planId: string, actorId: string) {
  const plan = await prisma.maintenancePlan.findUnique({
    where: { id: planId },
    select: { id: true, machineId: true, doneAt: true },
  });
  if (!plan) {
    throw new MachineError("PLAN_NOT_FOUND", "План ТО не найден");
  }
  if (plan.doneAt) {
    throw new MachineError("PLAN_DONE", "ТО уже выполнено");
  }

  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const done = await tx.maintenancePlan.update({
      where: { id: planId },
      data: { doneAt: now },
    });
    await tx.machine.update({
      where: { id: plan.machineId },
      data: { lastMaintenanceAt: now },
    });
    await logAudit(tx, {
      actorId,
      action: "MAINTENANCE_COMPLETE",
      entity: "MaintenancePlan",
      entityId: planId,
      diff: { after: { doneAt: now } },
    });
    return done;
  });
}

export async function listMaintenance(machineId: string) {
  const rows = await prisma.maintenancePlan.findMany({
    where: { machineId },
    orderBy: [{ doneAt: "asc" }, { scheduledAt: "asc" }],
  });
  return rows.map((p) => ({
    id: p.id,
    machineId: p.machineId,
    scheduledAt: p.scheduledAt.toISOString(),
    doneAt: p.doneAt ? p.doneAt.toISOString() : null,
    note: p.note,
  }));
}

export async function listDowntimes(machineId: string, limit = 100) {
  const rows = await prisma.machineDowntime.findMany({
    where: { machineId },
    orderBy: { startedAt: "desc" },
    take: limit,
  });
  return rows.map((d) => ({
    id: d.id,
    machineId: d.machineId,
    reason: d.reason,
    startedAt: d.startedAt.toISOString(),
    endedAt: d.endedAt ? d.endedAt.toISOString() : null,
    note: d.note,
    durationMinutes: downtimeMinutes(d.startedAt, d.endedAt),
  }));
}

// ------------------------------- OEE -------------------------------

export interface OeeDowntimeRow {
  id: string;
  reason: DowntimeReason;
  startedAt: string;
  endedAt: string | null;
  durationMinutes: number;
  note: string | null;
}

export interface OeeResult {
  machineId: string;
  from: string;
  to: string;
  fundMinutes: number;
  downtimeMinutes: number;
  availabilityPct: number;
  performancePct: number;
  qualityPct: number;
  oeePct: number;
  normMinutes: number;
  actualMinutes: number;
  operationsDone: number;
  goodCount: number;
  totalCount: number;
  downtimes: OeeDowntimeRow[];
}

/** Минуты простоя в окне [from, to], усечённые границами окна. */
function clampedDowntimeMinutes(
  startedAt: Date,
  endedAt: Date | null,
  from: Date,
  to: Date,
): number {
  const start = startedAt < from ? from : startedAt;
  const realEnd = endedAt ?? to; // открытый простой считаем до конца окна
  const end = realEnd > to ? to : realEnd;
  const ms = end.getTime() - start.getTime();
  return ms > 0 ? ms / 60000 : 0;
}

function downtimeMinutes(startedAt: Date, endedAt: Date | null): number {
  const end = endedAt ?? new Date();
  const ms = end.getTime() - startedAt.getTime();
  return ms > 0 ? Math.round(ms / 60000) : 0;
}

/**
 * Рассчитать OEE станка за период [from, to].
 * - Availability = (фонд − Σ downtime) / фонд.
 * - Performance  = Σ normMinutes / Σ actualMinutes по DONE/QC_PASSED задачам (cap 100%).
 * - Quality      = годные / всего по задачам станка (через дефекты инспекций); нет данных → 100%.
 * - OEE = A × P × Q.
 * Безопасно к нулю/пустым: фонд 0 → A 0; нет задач → P 0; нет инспекций → Q 100.
 */
export async function getOee(
  machineId: string,
  range: { from?: Date; to?: Date } = {},
): Promise<OeeResult> {
  const machine = await prisma.machine.findUnique({
    where: { id: machineId },
    select: { id: true },
  });
  if (!machine) {
    throw new MachineError("NOT_FOUND", "Станок не найден");
  }

  const to = range.to ?? new Date();
  // Окно по умолчанию — 30 дней назад.
  const from =
    range.from ?? new Date(to.getTime() - 30 * 24 * 60 * 60 * 1000);

  // --- Availability ---
  const fundMs = Math.max(0, to.getTime() - from.getTime());
  const fundMinutes = fundMs / 60000;

  const downtimeRows = await prisma.machineDowntime.findMany({
    where: {
      machineId,
      startedAt: { lt: to },
      OR: [{ endedAt: null }, { endedAt: { gt: from } }],
    },
    orderBy: { startedAt: "desc" },
  });

  let downtimeMin = 0;
  const downtimes: OeeDowntimeRow[] = downtimeRows.map((d) => {
    const clamped = clampedDowntimeMinutes(d.startedAt, d.endedAt, from, to);
    downtimeMin += clamped;
    return {
      id: d.id,
      reason: d.reason,
      startedAt: d.startedAt.toISOString(),
      endedAt: d.endedAt ? d.endedAt.toISOString() : null,
      durationMinutes: Math.round(clamped),
      note: d.note,
    };
  });
  // Простой не может превышать фонд.
  if (downtimeMin > fundMinutes) downtimeMin = fundMinutes;

  const availabilityPct =
    fundMinutes > 0
      ? round1(((fundMinutes - downtimeMin) / fundMinutes) * 100)
      : 0;

  // --- Performance + Quality по задачам станка за период (по finishedAt) ---
  const tasks = await prisma.productionTask.findMany({
    where: {
      machineId,
      status: { in: ["DONE", "QC_PASSED"] },
      finishedAt: { gte: from, lte: to },
    },
    select: {
      id: true,
      normMinutes: true,
      actualMinutes: true,
    },
  });

  let normMinutes = 0;
  let actualMinutes = 0;
  tasks.forEach((tk) => {
    normMinutes += num(tk.normMinutes);
    actualMinutes += num(tk.actualMinutes);
  });
  const operationsDone = tasks.length;

  const performancePct =
    actualMinutes > 0
      ? Math.min(100, round1((normMinutes / actualMinutes) * 100))
      : 0;

  // Quality: всего инспекций по задачам станка vs «брак» (FAIL_*). Нет инспекций → 100%.
  const taskIds = tasks.map((tk) => tk.id);
  let goodCount = 0;
  let totalCount = 0;
  let qualityPct = 100;
  if (taskIds.length > 0) {
    const inspections = await prisma.qcInspection.findMany({
      where: { taskId: { in: taskIds }, result: { not: null } },
      select: { result: true },
    });
    totalCount = inspections.length;
    if (totalCount > 0) {
      goodCount = inspections.filter(
        (i) => i.result === "PASS" || i.result === "CONDITIONAL",
      ).length;
      qualityPct = round1((goodCount / totalCount) * 100);
    }
  }

  const oeePct = round1(
    (availabilityPct / 100) *
      (performancePct / 100) *
      (qualityPct / 100) *
      100,
  );

  return {
    machineId,
    from: from.toISOString(),
    to: to.toISOString(),
    fundMinutes: Math.round(fundMinutes),
    downtimeMinutes: Math.round(downtimeMin),
    availabilityPct,
    performancePct,
    qualityPct,
    oeePct,
    normMinutes,
    actualMinutes,
    operationsDone,
    goodCount,
    totalCount,
    downtimes,
  };
}

// ------------------------------- listMachines -------------------------------

export interface MachineListRow {
  id: string;
  name: string;
  inventoryNo: string;
  serialNo: string | null;
  kind: MachineKind;
  status: MachineStatus;
  workCenterId: string;
  workCenterName: string;
  runningHours: number;
  maintenanceIntervalHours: number | null;
  lastMaintenanceAt: string | null;
  nextMaintenanceAt: string | null;
  maintenanceOverdue: boolean;
  openDowntimeReason: DowntimeReason | null;
  openDowntimeSince: string | null;
}

/** Карточки парка: статус, моточасы, посл. ТО, ближайший ППР, текущий простой. */
export async function listMachines(filter?: {
  status?: MachineStatus;
  workCenterId?: string;
}): Promise<MachineListRow[]> {
  const where: Prisma.MachineWhereInput = {};
  if (filter?.status) where.status = filter.status;
  if (filter?.workCenterId) where.workCenterId = filter.workCenterId;

  const machines = await prisma.machine.findMany({
    where,
    orderBy: { name: "asc" },
    include: {
      workCenter: { select: { name: true } },
      downtimes: {
        where: { endedAt: null },
        orderBy: { startedAt: "desc" },
        take: 1,
      },
      maintenancePlans: {
        where: { doneAt: null },
        orderBy: { scheduledAt: "asc" },
        take: 1,
      },
    },
  });

  const now = Date.now();
  return machines.map((m) => {
    const open = m.downtimes[0] ?? null;
    const nextPlan = m.maintenancePlans[0] ?? null;
    const nextMaintenanceAt = nextPlan ? nextPlan.scheduledAt : null;
    const maintenanceOverdue =
      nextMaintenanceAt != null && nextMaintenanceAt.getTime() < now;
    return {
      id: m.id,
      name: m.name,
      inventoryNo: m.inventoryNo,
      serialNo: m.serialNo,
      kind: m.kind,
      status: m.status,
      workCenterId: m.workCenterId,
      workCenterName: m.workCenter.name,
      runningHours: num(m.runningHours),
      maintenanceIntervalHours: m.maintenanceIntervalHours,
      lastMaintenanceAt: m.lastMaintenanceAt
        ? m.lastMaintenanceAt.toISOString()
        : null,
      nextMaintenanceAt: nextMaintenanceAt
        ? nextMaintenanceAt.toISOString()
        : null,
      maintenanceOverdue,
      openDowntimeReason: open ? open.reason : null,
      openDowntimeSince: open ? open.startedAt.toISOString() : null,
    };
  });
}

/** Детальная карточка станка (статические поля + текущий простой). */
export async function getMachineDetail(machineId: string) {
  const m = await prisma.machine.findUnique({
    where: { id: machineId },
    include: {
      workCenter: { select: { id: true, name: true, kind: true } },
      downtimes: {
        where: { endedAt: null },
        orderBy: { startedAt: "desc" },
        take: 1,
      },
    },
  });
  if (!m) return null;

  const open = m.downtimes[0] ?? null;
  return {
    id: m.id,
    name: m.name,
    inventoryNo: m.inventoryNo,
    serialNo: m.serialNo,
    kind: m.kind,
    status: m.status,
    workCenterId: m.workCenterId,
    workCenterName: m.workCenter.name,
    workCenterKind: m.workCenter.kind,
    runningHours: num(m.runningHours),
    maintenanceIntervalHours: m.maintenanceIntervalHours,
    lastMaintenanceAt: m.lastMaintenanceAt
      ? m.lastMaintenanceAt.toISOString()
      : null,
    openDowntimeReason: open ? open.reason : null,
    openDowntimeSince: open ? open.startedAt.toISOString() : null,
    createdAt: m.createdAt.toISOString(),
  };
}

// ------------------------------- dashboard helper -------------------------------

/**
 * Доля времени в RUNNING по каждому станку за окно [from, to] = Availability.
 * Используется виджетом «Загруженность станков» дашборда. Безопасна к пустым.
 */
export async function machineRunningShare(
  from: Date,
  to: Date,
): Promise<Map<string, number>> {
  const fundMinutes = Math.max(0, (to.getTime() - from.getTime()) / 60000);
  const result = new Map<string, number>();
  if (fundMinutes <= 0) return result;

  const downtimes = await prisma.machineDowntime.findMany({
    where: {
      startedAt: { lt: to },
      OR: [{ endedAt: null }, { endedAt: { gt: from } }],
    },
    select: { machineId: true, startedAt: true, endedAt: true },
  });

  const downtimeByMachine = new Map<string, number>();
  downtimes.forEach((d) => {
    const mins = clampedDowntimeMinutes(d.startedAt, d.endedAt, from, to);
    downtimeByMachine.set(
      d.machineId,
      (downtimeByMachine.get(d.machineId) ?? 0) + mins,
    );
  });

  downtimeByMachine.forEach((mins, machineId) => {
    const capped = Math.min(mins, fundMinutes);
    const runningPct = round1(((fundMinutes - capped) / fundMinutes) * 100);
    result.set(machineId, runningPct);
  });

  return result;
}

// ------------------------------- helpers -------------------------------

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

