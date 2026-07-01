
"use client";

import { QrCode, RotateCcw } from "lucide-react";
import { Badge, Card, CardBody, CardHeader, PageHeader, Table, type Column } from "@/components/ui";
import { metalStock } from "@/lib/procasting-demo";

type StockRow = (typeof metalStock)[number];

export default function StockListPage() {
  const columns: Column<StockRow>[] = [
    { key: "material", header: "Материал", cell: (row) => <span className="font-medium">{row.material}</span> },
    { key: "receipt", header: "Приход", align: "right", cell: (row) => `${row.receipt.toLocaleString("ru-RU")} ${row.unit}` },
    { key: "issue", header: "Расход", align: "right", cell: (row) => `${row.issue.toLocaleString("ru-RU")} ${row.unit}` },
    { key: "balance", header: "Остаток", align: "right", cell: (row) => `${row.balance.toLocaleString("ru-RU")} ${row.unit}` },
    {
      key: "returns",
      header: "Деловой возврат после раскроя",
      align: "right",
      cell: (row) => <Badge tone="green">{row.returns} {row.unit}</Badge>,
    },
  ];

  return (
    <div>
      <PageHeader
        title="Intelligent Warehouse"
        subtitle="Склад металла: приход, расход, остаток и деловой возврат после раскроя."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardBody className="p-0 sm:p-2">
            <Table columns={columns} rows={metalStock} rowKey={(row) => row.material} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="QR делового возврата" action={<QrCode size={18} className="text-brand-slate" />} />
          <CardBody>
            <div className="mx-auto grid h-44 w-44 grid-cols-6 gap-1 rounded-lg bg-white p-3 ring-1 ring-slate-200">
              {Array.from({ length: 36 }).map((_, index) => (
                <div
                  key={index}
                  className={(index * 7 + index) % 5 < 2 ? "rounded-sm bg-brand-navy" : "rounded-sm bg-slate-100"}
                />
              ))}
            </div>
            <div className="mt-4 rounded-lg bg-surface-muted p-3 text-sm text-brand-slate">
              <div className="flex items-center gap-2 font-medium text-brand-navy">
                <RotateCcw size={16} />
                Возврат RET-2026-048
              </div>
              <p className="mt-1">Лист 12 мм 09Г2С · 156 кг · привязан к заказу PC-2026-0148.</p>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
