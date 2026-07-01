
"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Clock3, ListFilter } from "lucide-react";
import { Badge, Button, Card, CardBody, PageHeader, Table, type Column } from "@/components/ui";
import { procastingOrders } from "@/lib/procasting-demo";

type Filter = "all" | "inWork" | "overdue" | "done";
type OrderRow = (typeof procastingOrders)[number];

const filters: { value: Filter; label: string; icon: typeof ListFilter }[] = [
  { value: "all", label: "Все", icon: ListFilter },
  { value: "inWork", label: "В работе", icon: Clock3 },
  { value: "overdue", label: "Просроченные", icon: AlertTriangle },
  { value: "done", label: "Выполненные", icon: CheckCircle2 },
];

export default function OrdersListPage() {
  const [filter, setFilter] = useState<Filter>("all");
  const rows = useMemo(
    () => procastingOrders.filter((order) => filter === "all" || order.status === filter),
    [filter],
  );

  const columns: Column<OrderRow>[] = [
    {
      key: "number",
      header: "Номер заказа",
      cell: (order) => (
        <Link href="/order-card" className="font-semibold text-brand-navy hover:text-brand-accent">
          {order.number}
        </Link>
      ),
    },
    { key: "client", header: "Клиент", cell: (order) => order.client },
    { key: "product", header: "Изделие", cell: (order) => order.product },
    { key: "qty", header: "Количество", align: "right", cell: (order) => `${order.qty} шт` },
    { key: "stage", header: "Текущий этап", cell: (order) => stageBadge(order) },
    { key: "responsible", header: "Ответственный", cell: (order) => order.responsible },
    {
      key: "progress",
      header: "Готовность",
      align: "right",
      cell: (order) => <Progress value={order.progress} overdue={order.overdue} />,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Production Orders"
        subtitle="Заказы PROCASTING по металлическим деталям, метизам и арматуре."
      />

      <Card className="mb-4">
        <CardBody className="flex flex-wrap gap-2">
          {filters.map((item) => {
            const Icon = item.icon;
            return (
              <Button
                key={item.value}
                variant={filter === item.value ? "primary" : "secondary"}
                size="sm"
                onClick={() => setFilter(item.value)}
              >
                <Icon size={16} />
                {item.label}
              </Button>
            );
          })}
        </CardBody>
      </Card>

      <Card>
        <CardBody className="p-0 sm:p-2">
          <Table columns={columns} rows={rows} rowKey={(order) => order.id} />
        </CardBody>
      </Card>
    </div>
  );
}

function stageBadge(order: OrderRow) {
  if (order.overdue) return <Badge tone="red">{order.stage}</Badge>;
  if (order.status === "done") return <Badge tone="green">Выполнен</Badge>;
  return <Badge tone="blue">{order.stage}</Badge>;
}

function Progress({ value, overdue }: { value: number; overdue: boolean }) {
  return (
    <div className="ml-auto w-32">
      <div className="mb-1 text-right text-xs font-medium tabular-nums text-brand-navy">{value}%</div>
      <div className="h-2 rounded-full bg-slate-100">
        <div
          className={`h-2 rounded-full ${overdue ? "bg-red-500" : "bg-brand-accent"}`}
          style={{ width: `${value}%` }}
        />
      </div>
    </div>
  );
}
