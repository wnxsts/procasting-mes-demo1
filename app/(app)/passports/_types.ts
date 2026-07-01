// Client-side view types for Module 3 (Digital Product Passport).
// Mirror the shapes returned by lib/services/passport.service.ts. JSON dates
// arrive as ISO strings over the wire.

export type PassportStatus = "ACTIVE" | "REWORK" | "SCRAPPED";

export interface PassportListRow {
  id: string;
  uid: string;
  status: PassportStatus;
  materialGrade: string | null;
  materialHeatNo: string | null;
  manufacturedAt: string | null;
  productCode: string;
  productName: string;
  orderId: string;
  orderNumber: string;
  createdAt: string;
}

export interface PassportMediaRow {
  id: string;
  kind: string;
  url: string;
  caption: string | null;
  uploadedBy: string | null;
  createdAt: string;
}

export interface PassportEventRow {
  id: string;
  eventType: string;
  taskId: string | null;
  workCenter: string | null;
  operatorName: string | null;
  machineInvNo: string | null;
  params: unknown;
  occurredAt: string;
}

export interface PassportRouteStep {
  id: string;
  seq: number;
  status: string;
  workCenter: string;
  workCenterKind: string;
  machine: { name: string; inventoryNo: string } | null;
  assignee: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface PassportInspection {
  id: string;
  taskSeq: number;
  workCenter: string;
  checkpoint: string;
  inspector: string | null;
  result: string | null;
  measurements: unknown;
  passedAt: string | null;
  defects: {
    id: string;
    type: string;
    description: string;
    severity: string | null;
  }[];
}

export interface PassportDetail {
  id: string;
  uid: string;
  status: PassportStatus;
  createdAt: string;
  manufacturedAt: string | null;
  conclusion: unknown;
  orderItem: {
    id: string;
    qty: number;
    drawingNo: string | null;
    product: { id: string; code: string; name: string; unit: string };
    order: {
      id: string;
      number: string;
      status: string;
      counterparty: { id: string; name: string };
    };
  };
  material: {
    grade: string | null;
    heatNo: string | null;
    stockBatchId: string | null;
    batch: {
      id: string;
      batchNo: string;
      certNo: string | null;
      certMediaId: string | null;
      receivedAt: string;
      stockItem: { id: string; code: string; name: string };
    } | null;
  };
  manufacturing: {
    operators: string[];
    machines: { name: string; inventoryNo: string }[];
  };
  route: PassportRouteStep[];
  events: PassportEventRow[];
  media: PassportMediaRow[];
  qc: { verdict: "PASSED" | "FAILED" | "PENDING"; inspections: PassportInspection[] };
}

// ------------------------------- label maps -------------------------------

export const PASSPORT_STATUS_LABEL: Record<PassportStatus, string> = {
  ACTIVE: "Активен",
  REWORK: "Доработка",
  SCRAPPED: "Утиль",
};

export const PASSPORT_STATUS_TONE: Record<PassportStatus, "green" | "amber" | "red"> = {
  ACTIVE: "green",
  REWORK: "amber",
  SCRAPPED: "red",
};

export const MEDIA_KIND_LABEL: Record<string, string> = {
  INCOMING: "Входной контроль",
  STAGE: "Этап производства",
  WELD_MACRO: "Макрошлиф шва",
  QC: "ОТК",
  CERT: "Сертификат",
};

export const EVENT_TYPE_LABEL: Record<string, string> = {
  PASSPORT_CREATED: "Паспорт создан",
  MATERIAL_LINKED: "Привязан материал",
  QC_PASSED: "Контроль пройден",
  STATUS_CHANGED: "Изменён статус",
};

export function eventLabel(type: string): string {
  return EVENT_TYPE_LABEL[type] ?? type;
}
