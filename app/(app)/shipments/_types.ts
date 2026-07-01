// Client-side row/detail types for the shipments module. Mirror the service
// return shapes (camelCase, numbers — Decimal already converted server-side).

export interface ShipmentListRow {
  id: string;
  number: string;
  shippedAt: string;
  carrier: string | null;
  order: { id: string; number: string };
  counterparty: { id: string; name: string };
  itemCount: number;
  total: number;
}

export interface EligibleItem {
  orderItemId: string;
  productId: string;
  productCode: string;
  productName: string;
  unit: string;
  qty: number;
  shippedQty: number;
  available: number;
  unitPrice: number;
  status: string;
}

export interface ShipmentDetailLine {
  id: string;
  orderItemId: string;
  productCode: string;
  productName: string;
  unit: string;
  qty: number;
  unitPrice: number;
  amount: number;
}

export interface ShipmentDetail {
  id: string;
  number: string;
  carrier: string | null;
  shippedAt: string;
  createdAt: string;
  createdBy: string | null;
  order: { id: string; number: string; status: string };
  counterparty: {
    id: string;
    name: string;
    kind: string;
    bin: string | null;
    address: string | null;
    phone: string | null;
    contactPerson: string | null;
  };
  lines: ShipmentDetailLine[];
  total: number;
}

// Minimal order shape for the order picker on the "new shipment" screen.
export interface OrderPickRow {
  id: string;
  number: string;
  status: string;
  counterparty: { id: string; name: string } | null;
}

// Minimal counterparty shape for the list filter.
export interface CounterpartyPickRow {
  id: string;
  name: string;
}
