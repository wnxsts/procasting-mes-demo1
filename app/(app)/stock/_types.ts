// Shared client-side types for the Stock (Warehouse) module pages.
// Mirrors the camelCase payloads from app/api/stock/* — keep in sync.

export interface StockItemListRow {
  id: string;
  code: string;
  name: string;
  unit: string;
  minQty: number;
  available: number;
  belowMin: boolean;
  batchCount: number;
}

export interface LowStockAlert {
  stockItemId: string;
  code: string;
  name: string;
  unit: string;
  available: number;
  minQty: number;
}

export interface BatchDetailRow {
  id: string;
  batchNo: string;
  certNo: string | null;
  qtyReceived: number;
  qtyReserved: number;
  qtyIssued: number;
  available: number;
  receivedAt: string;
}

export interface ReservationDetailRow {
  id: string;
  batchId: string;
  batchNo: string;
  orderId: string;
  orderNumber: string | null;
  qty: number;
  createdAt: string;
}

export interface MoveDetailRow {
  id: string;
  batchId: string;
  batchNo: string;
  kind: StockMoveKind;
  qty: number;
  orderId: string | null;
  taskId: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface StockItemDetail {
  id: string;
  code: string;
  name: string;
  unit: string;
  minQty: number;
  available: number;
  belowMin: boolean;
  batches: BatchDetailRow[];
  reservations: ReservationDetailRow[];
  moves: MoveDetailRow[];
}

export type StockMoveKind =
  | "RECEIPT"
  | "ISSUE"
  | "RESERVE"
  | "RELEASE"
  | "ADJUST";

// Russian labels + badge tone per move kind.
export const MOVE_KIND_LABEL: Record<StockMoveKind, string> = {
  RECEIPT: "Приход",
  ISSUE: "Списание",
  RESERVE: "Резерв",
  RELEASE: "Освобождение",
  ADJUST: "Корректировка",
};

export const MOVE_KIND_TONE: Record<
  StockMoveKind,
  "grey" | "blue" | "green" | "red" | "amber" | "teal"
> = {
  RECEIPT: "green",
  ISSUE: "red",
  RESERVE: "blue",
  RELEASE: "amber",
  ADJUST: "grey",
};
