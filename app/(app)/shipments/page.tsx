"use client";

import { useState } from "react";
import Link from "next/link";
import { Truck, Plus, AlertTriangle } from "lucide-react";
import { apiList, ApiError, formatMoney, formatDate } from "@/lib/api";
import { useLocale } from "@/lib/i18n/client";
import { useCurrentUser } from "@/components/AppShell";
import {
  Card,
  CardBody,
  PageHeader,
  Table,
  Button,
  Select,
  EmptyState,
  type Column,
  type SelectOption,
} from "@/components/ui";
import type {
  ShipmentListRow,
  CounterpartyPickRow,
  OrderPickRow,
} from "./_types";

const ALL = "";

export default function ShipmentsListPage() {
  const { t } = useLocale();
  const { user } = useCurrentUser();
  const canCreate =
    user?.role === "MANAGER" ||
    user?.role === "WAREHOUSE" ||
    user?.role === "DIRECTOR" ||
    user?.role === "ADMIN";

  const [rows, setRows] = useState<ShipmentListRow[]>([]);
  const [counterparties, setCounterparties] = useState<CounterpartyPickRow[]>([]);
  const [orders, setOrders] = useState<OrderPickRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const [counterpartyId, setCounterpartyId] = useState(ALL);
  const [orderId, setOrderId] = useState(ALL);

  function load(cp = counterpartyId, ord = orderId) {
    setLoading(true);
    setError(false);
    const params = new URLSearchParams();
    if (cp) params.set("counterpartyId", cp);
    if (ord) params.set("orderId", ord);
    apiList<ShipmentListRow>(`/shipments?${params.toString()}`)
      .then((res) => {
        setRows(res.items);
        setLoading(false);
      })
      .catch((e) => {
        setError(!(e instanceof ApiError) || e.status !== 401);
        setLoading(false);
      });
  }

  if (!loaded && typeof window !== "undefined") {
    setLoaded(true);
    load(ALL, ALL);
    apiList<CounterpartyPickRow>("/counterparties")
      .then((res) => setCounterparties(res.items))
      .catch(() => setCounterparties([]));
    apiList<OrderPickRow>("/orders?page=1")
      .then((res) => setOrders(res.items))
      .catch(() => setOrders([]));
  }

  const cpOptions: SelectOption[] = [
    { value: ALL, label: t("common.all") },
    ...counterparties.map((c) => ({ value: c.id, label: c.name })),
  ];
  const orderOptions: SelectOption[] = [
    { value: ALL, label: t("common.all") },
    ...orders.map((o) => ({ value: o.id, label: o.number })),
  ];

  const columns: Column<ShipmentListRow>[] = [
    {
      key: "number",
      header: "№ отгрузки",
      cell: (s) => (
        <Link
          href={`/shipments/${s.id}`}
          className="font-medium text-brand-navy hover:text-brand-accent"
        >
          {s.number}
        </Link>
      ),
    },
    {
      key: "order",
      header: "Заказ",
      cell: (s) => (
        <Link
          href={`/orders/${s.order.id}`}
          className="text-brand-navy hover:text-brand-accent"
        >
          {s.order.number}
        </Link>
      ),
    },
    {
      key: "counterparty",
      header: "Контрагент",
      cell: (s) => s.counterparty.name,
    },
    {
      key: "shippedAt",
      header: "Дата",
      cell: (s) => formatDate(s.shippedAt),
    },
    {
      key: "carrier",
      header: "Перевозчик",
      cell: (s) => s.carrier || "—",
    },
    {
      key: "itemCount",
      header: "Позиций",
      align: "right",
      cell: (s) => <span className="tabular-nums">{s.itemCount}</span>,
    },
    {
      key: "total",
      header: "Сумма",
      align: "right",
      cell: (s) => <span className="tabular-nums">{formatMoney(s.total)}</span>,
    },
  ];

  return (
    <div>
      <PageHeader
        title={t("nav.shipment")}
        subtitle="История отгрузок, печать накладных и актов"
        actions={
          canCreate ? (
            <Link href="/shipments/new">
              <Button>
                <Plus size={18} />
                Новая отгрузка
              </Button>
            </Link>
          ) : null
        }
      />

      <Card className="mb-4">
        <CardBody className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Select
              label="Контрагент"
              options={cpOptions}
              value={counterpartyId}
              onChange={(e) => {
                setCounterpartyId(e.target.value);
                load(e.target.value, orderId);
              }}
            />
          </div>
          <div className="flex-1">
            <Select
              label="Заказ"
              options={orderOptions}
              value={orderId}
              onChange={(e) => {
                setOrderId(e.target.value);
                load(counterpartyId, e.target.value);
              }}
            />
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="p-0 sm:p-2">
          {error ? (
            <EmptyState
              icon={AlertTriangle}
              title={t("common.error")}
              action={
                <Button variant="secondary" size="sm" onClick={() => load()}>
                  {t("common.retry")}
                </Button>
              }
            />
          ) : (
            <Table
              columns={columns}
              rows={rows}
              rowKey={(s) => s.id}
              loading={loading}
              empty={
                <EmptyState
                  icon={Truck}
                  title={t("common.empty")}
                  description={
                    canCreate
                      ? "Создайте отгрузку по готовому заказу."
                      : undefined
                  }
                />
              }
            />
          )}
        </CardBody>
      </Card>
    </div>
  );
}
