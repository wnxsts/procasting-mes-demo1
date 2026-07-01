// Shared client-side types & helpers for the Orders module pages.
// Mirrors the camelCase payloads from app/api/orders/* — keep in sync.

export type OrderStatusCode =
  | "NEW"
  | "IN_WORK"
  | "PRODUCTION"
  | "QC"
  | "READY"
  | "PARTIALLY_SHIPPED"
  | "SHIPPED"
  | "ON_HOLD"
  | "CANCELLED";

export type ItemStatusCode =
  | "NEW"
  | "IN_WORK"
  | "PRODUCTION"
  | "QC"
  | "REWORK"
  | "READY"
  | "PARTIALLY_SHIPPED"
  | "SHIPPED"
  | "SCRAPPED"
  | "CANCELLED";

export type CounterpartyKind = "TOO" | "IP" | "INDIVIDUAL";

export interface OrderListRow {
  id: string;
  number: string;
  status: OrderStatusCode;
  currency: string;
  vatRate: number;
  deadline: string;
  note: string | null;
  counterparty: { id: string; name: string; kind: CounterpartyKind } | null;
  manager: { id: string; fullName: string } | null;
  itemCount: number;
  createdAt: string;
}

export interface CounterpartyRow {
  id: string;
  kind: CounterpartyKind;
  name: string;
  bin: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  contactPerson: string | null;
  note: string | null;
  isActive: boolean;
}

export interface ProductRow {
  id: string;
  code: string;
  name: string;
  unit: string;
  drawingNo: string | null;
  isActive: boolean;
}

export interface OrderItemDetail {
  id: string;
  qty: number;
  unitPrice: number;
  amount: number;
  drawingNo: string | null;
  status: ItemStatusCode;
  shippedQty: number;
  product: { id: string; code: string; name: string; unit: string };
}

export interface OrderStatusLogEntry {
  id: string;
  fromStatus: OrderStatusCode | null;
  toStatus: OrderStatusCode;
  reason: string | null;
  createdAt: string;
  changedBy: { id: string; fullName: string } | null;
}

export interface OrderDetail {
  id: string;
  number: string;
  status: OrderStatusCode;
  currency: string;
  vatRate: number;
  deadline: string;
  note: string | null;
  createdAt: string;
  cancelledAt: string | null;
  counterparty: CounterpartyRow;
  manager: { id: string; fullName: string; role: string } | null;
  items: OrderItemDetail[];
  statusLogs: OrderStatusLogEntry[];
}

// --- Russian labels for statuses that have no shared i18n key (per-item) ---

export const ITEM_STATUS_LABEL: Record<ItemStatusCode, string> = {
  NEW: "Новая",
  IN_WORK: "В работе",
  PRODUCTION: "Производство",
  QC: "Контроль",
  REWORK: "Доработка",
  READY: "Готово",
  PARTIALLY_SHIPPED: "Частично отгружено",
  SHIPPED: "Отгружено",
  SCRAPPED: "Брак",
  CANCELLED: "Отменена",
};

export const CP_KIND_LABEL: Record<CounterpartyKind, string> = {
  TOO: "ТОО",
  IP: "ИП",
  INDIVIDUAL: "Физ. лицо",
};

// All order statuses in lifecycle order (for the list filter).
export const ORDER_STATUSES: OrderStatusCode[] = [
  "NEW",
  "IN_WORK",
  "PRODUCTION",
  "QC",
  "READY",
  "PARTIALLY_SHIPPED",
  "SHIPPED",
  "ON_HOLD",
  "CANCELLED",
];

// Client mirror of lib/fsm/order-fsm.ts (kept in sync) — drives which manual
// action buttons are legal from the current status. The server FSM remains the
// source of truth; this only hides clearly-illegal actions.
export const ORDER_TRANSITIONS: Record<OrderStatusCode, OrderStatusCode[]> = {
  NEW: ["IN_WORK", "ON_HOLD", "CANCELLED"],
  IN_WORK: ["PRODUCTION", "ON_HOLD", "CANCELLED"],
  PRODUCTION: ["QC", "ON_HOLD", "CANCELLED"],
  QC: ["READY", "PRODUCTION", "ON_HOLD", "CANCELLED"],
  READY: ["PARTIALLY_SHIPPED", "SHIPPED", "ON_HOLD", "CANCELLED"],
  PARTIALLY_SHIPPED: ["SHIPPED", "ON_HOLD", "CANCELLED"],
  SHIPPED: [],
  ON_HOLD: [
    "NEW",
    "IN_WORK",
    "PRODUCTION",
    "QC",
    "READY",
    "PARTIALLY_SHIPPED",
    "CANCELLED",
  ],
  CANCELLED: [],
};
