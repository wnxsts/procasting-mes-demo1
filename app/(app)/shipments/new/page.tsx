"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, Truck, AlertTriangle } from "lucide-react";
import {
  apiList,
  apiPost,
  ApiError,
  formatMoney,
} from "@/lib/api";
import { useLocale } from "@/lib/i18n/client";
import { useCurrentUser } from "@/components/AppShell";
import {
  Card,
  CardHeader,
  CardBody,
  PageHeader,
  Button,
  Input,
  Select,
  Spinner,
  EmptyState,
  useToast,
  type SelectOption,
} from "@/components/ui";
import type { EligibleItem, OrderPickRow } from "../_types";

function todayIso(): string {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

interface LineState {
  checked: boolean;
  qty: string;
}

const ERROR_MESSAGES: Record<string, string> = {
  SHIP_QTY_EXCEEDED: "Превышено доступное количество",
  ITEM_NOT_READY: "Позиция не прошла ОТК",
  NO_LINES: "Выберите хотя бы одну позицию",
  ORDER_NOT_FOUND: "Заказ не найден",
};

export default function NewShipmentPage() {
  const { t } = useLocale();
  const toast = useToast();
  const router = useRouter();
  const { user } = useCurrentUser();
  const canCreate =
    user?.role === "MANAGER" ||
    user?.role === "WAREHOUSE" ||
    user?.role === "DIRECTOR" ||
    user?.role === "ADMIN";

  const [orders, setOrders] = useState<OrderPickRow[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [orderId, setOrderId] = useState("");
  const [items, setItems] = useState<EligibleItem[]>([]);
  const [itemsLoading, setItemsLoading] = useState(false);
  const [lines, setLines] = useState<Record<string, LineState>>({});

  const [carrier, setCarrier] = useState("");
  const [shippedAt, setShippedAt] = useState(todayIso());
  const [saving, setSaving] = useState(false);

  if (!loaded && typeof window !== "undefined") {
    setLoaded(true);
    apiList<OrderPickRow>("/orders?page=1")
      .then((res) => setOrders(res.items))
      .catch(() => setOrders([]));
  }

  function selectOrder(id: string) {
    setOrderId(id);
    setItems([]);
    setLines({});
    if (!id) return;
    setItemsLoading(true);
    apiList<EligibleItem>(`/orders/${id}/eligible-items`)
      .then((res) => {
        setItems(res.items);
        const init: Record<string, LineState> = {};
        res.items.forEach((it) => {
          init[it.orderItemId] = { checked: false, qty: String(it.available) };
        });
        setLines(init);
        setItemsLoading(false);
      })
      .catch((e) => {
        setItemsLoading(false);
        toast.error(e instanceof ApiError ? e.message : "Ошибка загрузки позиций");
      });
  }

  function toggle(orderItemId: string, checked: boolean) {
    setLines((prev) => ({
      ...prev,
      [orderItemId]: { ...prev[orderItemId], checked },
    }));
  }

  function setQty(orderItemId: string, qty: string) {
    setLines((prev) => ({
      ...prev,
      [orderItemId]: { ...prev[orderItemId], qty },
    }));
  }

  const selectedLines = items
    .filter((it) => lines[it.orderItemId]?.checked)
    .map((it) => ({
      item: it,
      qty: Number(lines[it.orderItemId]?.qty ?? 0),
    }));

  const total = selectedLines.reduce(
    (sum, l) => sum + l.qty * l.item.unitPrice,
    0,
  );

  const orderOptions: SelectOption[] = [
    { value: "", label: "— выберите заказ —" },
    ...orders.map((o) => ({
      value: o.id,
      label: `${o.number}${o.counterparty ? ` · ${o.counterparty.name}` : ""}`,
    })),
  ];

  function submit() {
    if (!orderId) {
      toast.error("Выберите заказ");
      return;
    }
    const payloadLines: { orderItemId: string; qty: number }[] = [];
    for (const l of selectedLines) {
      if (!(l.qty > 0)) {
        toast.error("Количество должно быть больше нуля");
        return;
      }
      if (l.qty > l.item.available) {
        toast.error(
          `«${l.item.productName}»: превышено доступное (${l.item.available})`,
        );
        return;
      }
      payloadLines.push({ orderItemId: l.item.orderItemId, qty: l.qty });
    }
    if (payloadLines.length === 0) {
      toast.error("Выберите хотя бы одну позицию");
      return;
    }

    setSaving(true);
    apiPost<{ id: string }>("/shipments", {
      orderId,
      carrier: carrier.trim() || null,
      shippedAt: new Date(shippedAt).toISOString(),
      lines: payloadLines,
    })
      .then((res) => {
        toast.success("Отгрузка создана");
        router.push(`/shipments/${res.id}`);
      })
      .catch((e) => {
        setSaving(false);
        const code = e instanceof ApiError ? e.code : "";
        toast.error(
          ERROR_MESSAGES[code] ??
            (e instanceof ApiError ? e.message : "Ошибка создания отгрузки"),
        );
      });
  }

  if (!canCreate) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Недостаточно прав"
        description="Создание отгрузок доступно складу, менеджеру и директору."
      />
    );
  }

  return (
    <div>
      <PageHeader
        title="Новая отгрузка"
        subtitle="Выберите заказ и позиции к отгрузке"
        actions={
          <Link href="/shipments">
            <Button variant="secondary">
              <ArrowLeft size={18} />
              К списку
            </Button>
          </Link>
        }
      />

      <Card className="mb-4">
        <CardHeader title="Заказ и реквизиты" />
        <CardBody className="grid gap-3 sm:grid-cols-3">
          <Select
            label="Заказ"
            options={orderOptions}
            value={orderId}
            onChange={(e) => selectOrder(e.target.value)}
          />
          <Input
            label="Перевозчик"
            value={carrier}
            onChange={(e) => setCarrier(e.target.value)}
            hint="Необязательно"
          />
          <Input
            label="Дата отгрузки"
            type="date"
            value={shippedAt}
            onChange={(e) => setShippedAt(e.target.value)}
          />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Позиции к отгрузке" />
        <CardBody className="p-0">
          {!orderId ? (
            <EmptyState
              icon={Truck}
              title="Выберите заказ"
              description="Доступные к отгрузке позиции появятся после выбора заказа."
            />
          ) : itemsLoading ? (
            <div className="flex items-center justify-center py-12">
              <Spinner size={24} />
            </div>
          ) : items.length === 0 ? (
            <EmptyState
              icon={AlertTriangle}
              title="Нет позиций к отгрузке"
              description="В заказе нет позиций, прошедших ОТК и доступных к отгрузке."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wide text-brand-slate">
                    <th className="px-4 py-3 text-left"> </th>
                    <th className="px-4 py-3 text-left">Изделие</th>
                    <th className="px-4 py-3 text-right">Заказано</th>
                    <th className="px-4 py-3 text-right">Отгружено</th>
                    <th className="px-4 py-3 text-right">Доступно</th>
                    <th className="px-4 py-3 text-right">Цена</th>
                    <th className="px-4 py-3 text-right">К отгрузке</th>
                    <th className="px-4 py-3 text-right">Сумма</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((it) => {
                    const line = lines[it.orderItemId];
                    const checked = line?.checked ?? false;
                    const qty = Number(line?.qty ?? 0);
                    const exceeds = qty > it.available;
                    return (
                      <tr
                        key={it.orderItemId}
                        className="border-b border-slate-100 last:border-0"
                      >
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            className="h-4 w-4 accent-brand-navy"
                            checked={checked}
                            onChange={(e) =>
                              toggle(it.orderItemId, e.target.checked)
                            }
                          />
                        </td>
                        <td className="px-4 py-3 text-brand-navy">
                          <span className="font-medium">{it.productCode}</span>
                          <span className="text-brand-slate"> · {it.productName}</span>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {it.qty} {it.unit}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {it.shippedQty}
                        </td>
                        <td className="px-4 py-3 text-right font-medium tabular-nums">
                          {it.available}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatMoney(it.unitPrice)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <input
                            type="number"
                            min={1}
                            max={it.available}
                            step={1}
                            disabled={!checked}
                            value={line?.qty ?? ""}
                            onChange={(e) =>
                              setQty(it.orderItemId, e.target.value)
                            }
                            className={
                              "min-h-[36px] w-24 rounded-lg border bg-white px-2 text-right text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-accent/40 disabled:bg-slate-50 disabled:text-slate-400 " +
                              (exceeds && checked
                                ? "border-red-400"
                                : "border-slate-200")
                            }
                          />
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {checked ? formatMoney(qty * it.unitPrice) : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      {orderId && items.length > 0 && (
        <div className="mt-4 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
          <div className="text-sm text-brand-slate">
            Выбрано позиций:{" "}
            <span className="font-medium text-brand-navy">
              {selectedLines.length}
            </span>{" "}
            · Сумма:{" "}
            <span className="font-semibold text-brand-navy">
              {formatMoney(total)}
            </span>
          </div>
          <Button
            onClick={submit}
            loading={saving}
            disabled={selectedLines.length === 0}
          >
            <Truck size={18} />
            Создать отгрузку
          </Button>
        </div>
      )}
    </div>
  );
}
