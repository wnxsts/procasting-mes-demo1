// Shared client-side types + labels for the Equipment (Module 5) pages.
// Mirrors the camelCase payloads from app/api/machines/* — keep in sync.

export type MachineKindCode = "CNC" | "LATHE" | "MILLING" | "LASER" | "OTHER";

export type MachineStatusCode =
  | "RUNNING"
  | "IDLE"
  | "MAINTENANCE"
  | "BREAKDOWN";

export type DowntimeReasonCode =
  | "PLANNED"
  | "SETUP"
  | "BREAKDOWN"
  | "NO_MATERIAL"
  | "NO_OPERATOR"
  | "OTHER";

export interface MachineListRow {
  id: string;
  name: string;
  inventoryNo: string;
  serialNo: string | null;
  kind: MachineKindCode;
  status: MachineStatusCode;
  workCenterId: string;
  workCenterName: string;
  runningHours: number;
  maintenanceIntervalHours: number | null;
  lastMaintenanceAt: string | null;
  nextMaintenanceAt: string | null;
  maintenanceOverdue: boolean;
  openDowntimeReason: DowntimeReasonCode | null;
  openDowntimeSince: string | null;
}

export interface MachineDetail {
  id: string;
  name: string;
  inventoryNo: string;
  serialNo: string | null;
  kind: MachineKindCode;
  status: MachineStatusCode;
  workCenterId: string;
  workCenterName: string;
  workCenterKind: string;
  runningHours: number;
  maintenanceIntervalHours: number | null;
  lastMaintenanceAt: string | null;
  openDowntimeReason: DowntimeReasonCode | null;
  openDowntimeSince: string | null;
  createdAt: string;
}

export interface DowntimeRow {
  id: string;
  machineId: string;
  reason: DowntimeReasonCode;
  startedAt: string;
  endedAt: string | null;
  note: string | null;
  durationMinutes: number;
}

export interface MaintenanceRow {
  id: string;
  machineId: string;
  scheduledAt: string;
  doneAt: string | null;
  note: string | null;
}

export interface OeeDowntimeRow {
  id: string;
  reason: DowntimeReasonCode;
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

export interface WorkCenterOption {
  id: string;
  name: string;
  kind: string;
  nominalCapacityMinPerDay: number;
}

// ------------------------------- labels / tones -------------------------------

export const MACHINE_KIND_LABEL: Record<MachineKindCode, string> = {
  CNC: "ЧПУ",
  LATHE: "Токарный",
  MILLING: "Фрезерный",
  LASER: "Лазер",
  OTHER: "Прочее",
};

export const MACHINE_STATUS_LABEL: Record<MachineStatusCode, string> = {
  RUNNING: "В работе",
  IDLE: "Простой",
  MAINTENANCE: "ТО / ремонт",
  BREAKDOWN: "Поломка",
};

export const MACHINE_STATUS_TONE: Record<
  MachineStatusCode,
  "green" | "grey" | "amber" | "red"
> = {
  RUNNING: "green",
  IDLE: "grey",
  MAINTENANCE: "amber",
  BREAKDOWN: "red",
};

export const DOWNTIME_REASON_LABEL: Record<DowntimeReasonCode, string> = {
  PLANNED: "Плановый",
  SETUP: "Переналадка",
  BREAKDOWN: "Поломка",
  NO_MATERIAL: "Нет материала",
  NO_OPERATOR: "Нет оператора",
  OTHER: "Прочее",
};

export const DOWNTIME_REASON_TONE: Record<
  DowntimeReasonCode,
  "blue" | "purple" | "red" | "amber" | "orange" | "grey"
> = {
  PLANNED: "blue",
  SETUP: "purple",
  BREAKDOWN: "red",
  NO_MATERIAL: "amber",
  NO_OPERATOR: "orange",
  OTHER: "grey",
};

/** Format whole minutes as "Xч Yмин" / "Yмин". */
export function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m === 0) return "0 мин";
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem} мин`;
  if (rem === 0) return `${h} ч`;
  return `${h} ч ${rem} мин`;
}
