
"use client";

import { AlertTriangle, ShieldCheck } from "lucide-react";
import { Badge, Card, CardBody, PageHeader, StatCard, Table, type Column } from "@/components/ui";
import { qcRows } from "@/lib/procasting-demo";

type QcRow = (typeof qcRows)[number];

export default function QcQueuePage() {
  const passed = qcRows.filter((row) => row.passed).length;
  const failed = qcRows.length - passed;

  const columns: Column<QcRow>[] = [
    { key: "product", header: "Изделие", cell: (row) => row.product },
    { key: "operator", header: "Оператор", cell: (row) => row.operator },
    { key: "equipment", header: "Оборудование", cell: (row) => row.equipment },
    { key: "date", header: "Дата", cell: (row) => row.date },
    {
      key: "status",
      header: "Статус",
      cell: (row) => row.passed ? <Badge tone="green">Прошла ОТК</Badge> : <Badge tone="red">Не прошла</Badge>,
    },
    { key: "reason", header: "Причина брака", cell: (row) => row.reason || "—" },
  ];

  return (
    <div>
      <PageHeader
        title="Quality Control"
        subtitle="ОТК по металлическим изделиям: статус, оборудование контроля и причина брака."
      />

      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StatCard label="Прошла ОТК" value={passed} icon={ShieldCheck} tone="success" />
        <StatCard label="Не прошла" value={failed} icon={AlertTriangle} tone="danger" />
      </div>

      <Card>
        <CardBody className="p-0 sm:p-2">
          <Table columns={columns} rows={qcRows} rowKey={(row) => `${row.product}-${row.date}`} />
        </CardBody>
      </Card>
    </div>
  );
}
