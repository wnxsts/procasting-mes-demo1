"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  AlertTriangle,
  Printer,
  FileText,
  Truck,
} from "lucide-react";
import {
  apiGet,
  ApiError,
  formatMoney,
  formatDate,
  formatDateTime,
} from "@/lib/api";
import { useLocale } from "@/lib/i18n/client";
import {
  Card,
  CardHeader,
  CardBody,
  Button,
  Badge,
  StatusBadge,
  Spinner,
  EmptyState,
} from "@/components/ui";
import type { ShipmentDetail } from "../_types";

const KIND_LABEL: Record<string, string> = {
  TOO: "ТОО",
  IP: "ИП",
  INDIVIDUAL: "Физ. лицо",
};

const ORDER_STATUS_LABEL: Record<string, string> = {
  NEW: "Новый",
  IN_WORK: "В работе",
  PRODUCTION: "Производство",
  QC: "ОТК",
  READY: "Готов",
  PARTIALLY_SHIPPED: "Частично отгружен",
  SHIPPED: "Отгружен",
  ON_HOLD: "На паузе",
  CANCELLED: "Отменён",
};

export default function ShipmentDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const { t } = useLocale();

  const [detail, setDetail] = useState<ShipmentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<"none" | "notFound" | "generic">("none");
  const [loaded, setLoaded] = useState(false);

  if (!loaded && typeof window !== "undefined" && id) {
    setLoaded(true);
    apiGet<ShipmentDetail>(`/shipments/${id}`)
      .then((d) => {
        setDetail(d);
        setLoading(false);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 404) setError("notFound");
        else if (!(e instanceof ApiError) || e.status !== 401)
          setError("generic");
        setLoading(false);
      });
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Spinner size={28} />
      </div>
    );
  }

  if (error === "notFound") {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Отгрузка не найдена"
        action={
          <Link href="/shipments">
            <Button variant="secondary" size="sm">
              К списку
            </Button>
          </Link>
        }
      />
    );
  }

  if (error === "generic" || !detail) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title={t("common.error")}
        action={
          <Link href="/shipments">
            <Button variant="secondary" size="sm">
              К списку
            </Button>
          </Link>
        }
      />
    );
  }

  const c = detail.counterparty;

  return (
    <div>
      <div className="mb-4">
        <Link
          href="/shipments"
          className="inline-flex items-center gap-1 text-sm text-brand-slate hover:text-brand-navy"
        >
          <ArrowLeft size={16} />
          К списку отгрузок
        </Link>
      </div>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-brand-navy sm:text-2xl">
            <Truck size={22} className="text-brand-accent" />
            Отгрузка {detail.number}
          </h1>
          <p className="mt-1 text-sm text-brand-slate">
            Заказ{" "}
            <Link
              href={`/orders/${detail.order.id}`}
              className="font-medium text-brand-navy hover:text-brand-accent"
            >
              {detail.order.number}
            </Link>{" "}
            ·{" "}
            <StatusBadge
              status={detail.order.status}
              label={
                ORDER_STATUS_LABEL[detail.order.status] ?? detail.order.status
              }
            />
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href={`/api/shipments/${detail.id}/waybill`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Button variant="secondary">
              <Printer size={18} />
              Печать накладной
            </Button>
          </a>
          <a
            href={`/api/shipments/${detail.id}/act`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Button variant="secondary">
              <FileText size={18} />
              Печать акта
            </Button>
          </a>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Реквизиты отгрузки" />
          <CardBody className="space-y-2 text-sm">
            <Row label="№ отгрузки" value={detail.number} />
            <Row label="Дата отгрузки" value={formatDate(detail.shippedAt)} />
            <Row label="Перевозчик" value={detail.carrier || "—"} />
            <Row label="Создал" value={detail.createdBy || "—"} />
            <Row label="Создано" value={formatDateTime(detail.createdAt)} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Грузополучатель" />
          <CardBody className="space-y-2 text-sm">
            <div className="flex items-center gap-2">
              <span className="font-medium text-brand-navy">{c.name}</span>
              <Badge tone="grey">{KIND_LABEL[c.kind] ?? c.kind}</Badge>
            </div>
            <Row label="БИН/ИИН" value={c.bin || "—"} />
            <Row label="Адрес" value={c.address || "—"} />
            <Row label="Телефон" value={c.phone || "—"} />
            <Row label="Контактное лицо" value={c.contactPerson || "—"} />
          </CardBody>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader title="Позиции" />
        <CardBody className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-brand-slate">
                  <th className="px-4 py-3 text-right">№</th>
                  <th className="px-4 py-3 text-left">Изделие</th>
                  <th className="px-4 py-3 text-left">Ед.</th>
                  <th className="px-4 py-3 text-right">Кол-во</th>
                  <th className="px-4 py-3 text-right">Цена</th>
                  <th className="px-4 py-3 text-right">Сумма</th>
                </tr>
              </thead>
              <tbody>
                {detail.lines.map((l, i) => (
                  <tr
                    key={l.id}
                    className="border-b border-slate-100 last:border-0 text-brand-navy"
                  >
                    <td className="px-4 py-3 text-right tabular-nums">{i + 1}</td>
                    <td className="px-4 py-3">
                      <span className="font-medium">{l.productCode}</span>
                      <span className="text-brand-slate"> · {l.productName}</span>
                    </td>
                    <td className="px-4 py-3">{l.unit}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{l.qty}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatMoney(l.unitPrice)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {formatMoney(l.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-200">
                  <td colSpan={5} className="px-4 py-3 text-right font-semibold text-brand-navy">
                    Итого:
                  </td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-brand-navy">
                    {formatMoney(detail.total)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="text-brand-slate">{label}</span>
      <span className="text-right font-medium text-brand-navy">{value}</span>
    </div>
  );
}
