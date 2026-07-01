import type { ItemStatus } from "@prisma/client";

/**
 * OrderItem FSM. Same backbone as Order + REWORK / SCRAPPED / PARTIALLY_SHIPPED.
 * Pure, DB-free, unit-testable.
 */

const TRANSITIONS: Record<ItemStatus, ItemStatus[]> = {
  NEW: ["IN_WORK", "CANCELLED"],
  IN_WORK: ["PRODUCTION", "CANCELLED"],
  PRODUCTION: ["QC", "CANCELLED"],
  QC: ["READY", "REWORK", "SCRAPPED", "PRODUCTION"],
  REWORK: ["PRODUCTION", "SCRAPPED"],
  READY: ["PARTIALLY_SHIPPED", "SHIPPED", "CANCELLED"],
  PARTIALLY_SHIPPED: ["SHIPPED", "CANCELLED"],
  SHIPPED: [],
  SCRAPPED: [],
  CANCELLED: [],
};

export function allowedItemTransitions(from: ItemStatus): ItemStatus[] {
  return TRANSITIONS[from] ?? [];
}

export function canItemTransition(from: ItemStatus, to: ItemStatus): boolean {
  return allowedItemTransitions(from).includes(to);
}
