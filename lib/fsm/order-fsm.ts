import type { OrderStatus } from "@prisma/client";

/**
 * Order FSM. Pure, DB-free, unit-testable.
 * Flow: NEW→IN_WORK→PRODUCTION→QC→READY→(PARTIALLY_SHIPPED|SHIPPED)
 *   QC→PRODUCTION (rollback on defects)
 *   any except SHIPPED → CANCELLED
 *   * → ON_HOLD → (back to the status it came from is handled by caller)
 * Order.status is a cached aggregate recomputed from OrderItem statuses in tx.
 */

const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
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

export function allowedOrderTransitions(from: OrderStatus): OrderStatus[] {
  return TRANSITIONS[from] ?? [];
}

export function canOrderTransition(
  from: OrderStatus,
  to: OrderStatus,
): boolean {
  return allowedOrderTransitions(from).includes(to);
}
