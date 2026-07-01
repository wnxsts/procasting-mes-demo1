"use client";

import { useState } from "react";
import Link from "next/link";
import { Search, ScanLine, AlertTriangle, ScrollText } from "lucide-react";
import { apiList, ApiError, formatDate } from "@/lib/api";
import { useLocale } from "@/lib/i18n/client";
import {
  Card,
  CardBody,
  PageHeader,
  Table,
  Badge,
  Input,
  Select,
  Button,
  EmptyState,
  type Column,
  type SelectOption,
} from "@/components/ui";
import {
  PASSPORT_STATUS_LABEL,
  PASSPORT_STATUS_TONE,
  type PassportListRow,
  type PassportStatus,
} from "./_types";

const STATUS_OPTIONS: SelectOption[] = [
  { value: "", label: "Все статусы" },
  { value: "ACTIVE", label: "Активен" },
  { value: "REWORK", label: "Доработка" },
  { value: "SCRAPPED", label: "Утиль" },
];

export default function PassportsListPage() {
  const { t } = useLocale();

  const [rows, setRows] = useState<PassportListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");

  function load(uid = search.trim(), st = status) {
    setLoading(true);
    setError(false);
    const params = new URLSearchParams();
    if (uid) params.set("uid", uid);
    if (st) params.set("status", st);
    apiList<PassportListRow>(`/passports?${params.toString()}`)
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
    load("", "");
  }

  const columns: Column<PassportListRow>[] = [
    {
      key: "uid",
      header: "UID",
      cell: (p) => (
        <Link
          href={`/passports/${encodeURIComponent(p.uid)}`}
          className="font-mono text-xs font-semibold text-brand-navy hover:text-brand-accent"
        >
          {p.uid}
        </Link>
      ),
    },
    {
      key: "product",
      header: "Изделие / заказ",
      cell: (p) => (
        <div>
          <p className="font-medium text-brand-navy">
            {p.productCode} · {p.productName}
          </p>
          <Link
            href={`/orders/${p.orderId}`}
            className="text-xs text-brand-slate hover:text-brand-accent"
          >
            Заказ {p.orderNumber}
          </Link>
        </div>
      ),
    },
    {
      key: "material",
      header: "Материал",
      cell: (p) =>
        p.materialGrade || p.materialHeatNo ? (
          <span className="text-sm">
            {p.materialGrade ?? "—"}
            {p.materialHeatNo ? (
              <span className="text-brand-slate"> · плавка {p.materialHeatNo}</span>
            ) : null}
          </span>
        ) : (
          <span className="text-brand-slate">—</span>
        ),
    },
    {
      key: "status",
      header: "Статус",
      cell: (p) => (
        <Badge tone={PASSPORT_STATUS_TONE[p.status]}>
          {PASSPORT_STATUS_LABEL[p.status]}
        </Badge>
      ),
    },
    {
      key: "manufacturedAt",
      header: "Изготовлен",
      cell: (p) => (p.manufacturedAt ? formatDate(p.manufacturedAt) : "—"),
    },
  ];

  return (
    <div>
      <PageHeader
        title={t("nav.passports")}
        subtitle="Цифровые паспорта изделий — реестр прослеживаемости (по единицам)"
        actions={
          <Link href="/production/terminal">
            <Button variant="secondary">
              <ScanLine size={18} />
              Скан-терминал
            </Button>
          </Link>
        }
      />

      <Card className="mb-4">
        <CardBody className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Input
              label="Поиск по UID"
              placeholder="CP-..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") load();
              }}
            />
          </div>
          <div className="w-full sm:w-48">
            <Select
              label="Статус"
              options={STATUS_OPTIONS}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                load(search.trim(), e.target.value);
              }}
            />
          </div>
          <Button variant="secondary" onClick={() => load()} aria-label={t("common.search")}>
            <Search size={18} />
          </Button>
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
              rowKey={(p) => p.id}
              loading={loading}
              empty={
                <EmptyState
                  icon={ScrollText}
                  title="Паспортов нет"
                  description="Паспорта создаются автоматически при запуске маршрута заказа."
                />
              }
            />
          )}
        </CardBody>
      </Card>
    </div>
  );
}
