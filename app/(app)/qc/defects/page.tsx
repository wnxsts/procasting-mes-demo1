"use client";

import { useState } from "react";
import { AlertTriangle, FileWarning, Filter } from "lucide-react";
import { apiList, formatDateTime, ApiError } from "@/lib/api";
import { useCurrentUser } from "@/components/AppShell";
import {
  Card,
  CardBody,
  CardHeader,
  PageHeader,
  Table,
  Badge,
  Button,
  Input,
  Select,
  EmptyState,
  type Column,
  type SelectOption,
} from "@/components/ui";
import {
  DEFECT_TYPES,
  DEFECT_TYPE_LABEL,
  type DefectType,
} from "../_lib";

// ----------------------------- data shapes -----------------------------------
// Mirrors GET /api/defects.

interface DefectRow {
  id: string;
  type: DefectType;
  description: string;
  severity: string | null;
  resolvedAt: string | null;
  createdAt: string;
  inspection: {
    id: string;
    result: string | null;
    task: {
      id: string;
      workCenter: { id: string; name: string } | null;
      orderItem: {
        id: string;
        product: { id: string; code: string; name: string };
        order: { id: string; number: string };
      };
    };
  };
}

const ROLES_ALLOWED = ["QC", "DIRECTOR", "ADMIN"];

export default function DefectsPage() {
  const { user } = useCurrentUser();

  const [rows, setRows] = useState<DefectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);

  // filters
  const [type, setType] = useState<string>("");
  const [from, setFrom] = useState<string>("");
  const [to, setTo] = useState<string>("");

  function load() {
    setLoading(true);
    setError(false);
    const qs = new URLSearchParams();
    if (type) qs.set("type", type);
    if (from) qs.set("from", from);
    if (to) qs.set("to", new Date(`${to}T23:59:59`).toISOString());
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    apiList<DefectRow>(`/defects${suffix}`)
      .then((res) => {
        setRows(res.items);
        setLoading(false);
      })
      .catch((e) => {
        setError(true);
        setLoading(false);
        void (e as ApiError);
      });
  }

  if (!loaded && typeof window !== "undefined") {
    setLoaded(true);
    load();
  }

  const role = user?.role;
  const allowed = role != null && ROLES_ALLOWED.includes(role);
  if (!allowed) {
    return (
      <Card>
        <CardBody>
          <EmptyState
            icon={FileWarning}
            title="Доступ ограничен"
            description="Журнал несоответствий доступен ОТК, директору и администратору."
          />
        </CardBody>
      </Card>
    );
  }

  const typeOptions: SelectOption[] = [
    { value: "", label: "Все типы" },
    ...DEFECT_TYPES.map((dt) => ({ value: dt, label: DEFECT_TYPE_LABEL[dt] })),
  ];

  const columns: Column<DefectRow>[] = [
    {
      key: "date",
      header: "Дата",
      cell: (r) => formatDateTime(r.createdAt),
    },
    {
      key: "type",
      header: "Тип дефекта",
      cell: (r) => <Badge tone="red">{DEFECT_TYPE_LABEL[r.type] ?? r.type}</Badge>,
    },
    {
      key: "desc",
      header: "Описание",
      cell: (r) => <span className="text-brand-navy">{r.description}</span>,
    },
    {
      key: "product",
      header: "Изделие / заказ",
      cell: (r) => (
        <div>
          <div className="font-medium text-brand-navy">
            {r.inspection.task.orderItem.product.code}
          </div>
          <div className="text-xs text-brand-slate">
            {r.inspection.task.orderItem.order.number}
            {r.inspection.task.workCenter
              ? ` · ${r.inspection.task.workCenter.name}`
              : ""}
          </div>
        </div>
      ),
    },
    {
      key: "result",
      header: "Вердикт",
      cell: (r) =>
        r.inspection.result ? (
          <Badge tone={r.inspection.result === "FAIL_SCRAP" ? "red" : "amber"}>
            {r.inspection.result === "FAIL_SCRAP" ? "Утиль" : "Доработка"}
          </Badge>
        ) : (
          "—"
        ),
    },
    {
      key: "resolved",
      header: "Статус",
      cell: (r) =>
        r.resolvedAt ? (
          <Badge tone="green">Закрыт</Badge>
        ) : (
          <Badge tone="orange">Открыт</Badge>
        ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Журнал несоответствий"
        subtitle="Реестр зарегистрированного брака по результатам инспекций ОТК."
      />

      <Card className="mb-6">
        <CardHeader title="Фильтры" />
        <CardBody>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4 sm:items-end">
            <Select
              label="Тип дефекта"
              options={typeOptions}
              value={type}
              onChange={(e) => setType(e.target.value)}
            />
            <Input
              type="date"
              label="С даты"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <Input
              type="date"
              label="По дату"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
            <Button variant="primary" onClick={load} loading={loading}>
              <Filter size={16} /> Применить
            </Button>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="p-0 sm:p-0">
          <div className="px-2 py-2 sm:px-2">
            {error ? (
              <EmptyState
                icon={AlertTriangle}
                title="Ошибка загрузки"
                action={
                  <Button variant="secondary" size="sm" onClick={load}>
                    Повторить
                  </Button>
                }
              />
            ) : (
              <Table
                columns={columns}
                rows={rows}
                rowKey={(r) => r.id}
                loading={loading}
                empty={
                  <EmptyState
                    icon={FileWarning}
                    title="Несоответствий нет"
                    description="По выбранным фильтрам брак не зарегистрирован."
                  />
                }
              />
            )}
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
