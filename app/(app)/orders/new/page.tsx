"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Plus, Trash2, ArrowLeft } from "lucide-react";
import { apiList, apiPost, ApiError, formatMoney } from "@/lib/api";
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
  useToast,
  type SelectOption,
} from "@/components/ui";
import type { CounterpartyRow, ProductRow, OrderDetail } from "../_types";

interface ManagerOption {
  id: string;
  fullName: string;
  role: string;
}

interface DraftItem {
  key: number;
  productId: string;
  qty: string;
  unitPrice: string;
  drawingNo: string;
  spec: string;
}

let itemSeq = 0;
function newItem(): DraftItem {
  itemSeq += 1;
  return { key: itemSeq, productId: "", qty: "1", unitPrice: "0", drawingNo: "", spec: "" };
}

export default function NewOrderPage() {
  const { t } = useLocale();
  const router = useRouter();
  const toast = useToast();
  const { user, loading: userLoading } = useCurrentUser();

  const canCreate = user?.role === "MANAGER" || user?.role === "ADMIN";
  const isAdmin = user?.role === "ADMIN";

  const [counterparties, setCounterparties] = useState<CounterpartyRow[]>([]);
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [managers, setManagers] = useState<ManagerOption[]>([]);
  const [refsLoaded, setRefsLoaded] = useState(false);
  const [refsLoading, setRefsLoading] = useState(true);

  const [counterpartyId, setCounterpartyId] = useState("");
  // ADMIN picks the responsible manager; MANAGER always creates on self.
  const [managerId, setManagerId] = useState("");
  const [deadline, setDeadline] = useState("");
  const [note, setNote] = useState("");
  const [items, setItems] = useState<DraftItem[]>([newItem()]);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Load reference data once (client only, after the user role is known so we
  // know whether to fetch the manager list). Inline .then avoids
  // setState-in-effect.
  if (!refsLoaded && typeof window !== "undefined" && !userLoading && user) {
    setRefsLoaded(true);
    setManagerId(user.id); // default responsible manager = current user
    const adminLoad = user.role === "ADMIN";
    Promise.all([
      apiList<CounterpartyRow>("/counterparties"),
      apiList<ProductRow>("/products"),
      adminLoad
        ? apiList<ManagerOption>("/users?role=MANAGER")
        : Promise.resolve({ items: [] as ManagerOption[], total: 0 }),
    ])
      .then(([cps, prods, mgrs]) => {
        setCounterparties(cps.items.filter((c) => c.isActive !== false));
        setProducts(prods.items.filter((p) => p.isActive !== false));
        setManagers(mgrs.items);
        setRefsLoading(false);
      })
      .catch(() => {
        setRefsLoading(false);
        toast.error("Не удалось загрузить справочники");
      });
  }

  const cpOptions: SelectOption[] = counterparties.map((c) => ({
    value: c.id,
    label: c.name,
  }));
  const productOptions: SelectOption[] = products.map((p) => ({
    value: p.id,
    label: `${p.code} — ${p.name}`,
  }));
  const managerOptions: SelectOption[] = managers.map((m) => ({
    value: m.id,
    label: m.fullName,
  }));

  function productUnit(productId: string): string {
    return products.find((p) => p.id === productId)?.unit ?? "шт";
  }

  function rowAmount(it: DraftItem): number {
    const qty = Number(it.qty) || 0;
    const price = Number(it.unitPrice) || 0;
    return qty * price;
  }

  const grandTotal = items.reduce((sum, it) => sum + rowAmount(it), 0);

  function updateItem(key: number, patch: Partial<DraftItem>) {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
  }

  function addItem() {
    setItems((prev) => [...prev, newItem()]);
  }

  function removeItem(key: number) {
    setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.key !== key) : prev));
  }

  function validate(): boolean {
    const errs: Record<string, string> = {};
    if (!counterpartyId) errs.counterparty = "Выберите контрагента";
    if (isAdmin && !managerId) errs.manager = "Выберите ответственного менеджера";
    if (!deadline) errs.deadline = "Укажите срок";
    let hasValidItem = false;
    items.forEach((it) => {
      if (it.productId && Number(it.qty) > 0) hasValidItem = true;
    });
    if (!hasValidItem) errs.items = "Добавьте хотя бы одну позицию с изделием и количеством";
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  function submit() {
    if (!user) return;
    if (!validate()) return;
    setSubmitting(true);

    const payloadItems = items
      .filter((it) => it.productId && Number(it.qty) > 0)
      .map((it) => {
        let spec: unknown = null;
        const raw = it.spec.trim();
        if (raw) {
          try {
            spec = JSON.parse(raw);
          } catch {
            spec = raw; // store free-text spec as a string when not valid JSON
          }
        }
        return {
          productId: it.productId,
          qty: Math.trunc(Number(it.qty)),
          unitPrice: Number(it.unitPrice) || 0,
          drawingNo: it.drawingNo.trim() || null,
          spec,
        };
      });

    apiPost<OrderDetail>("/orders", {
      counterpartyId,
      // ADMIN assigns a manager; MANAGER creates on self.
      managerId: isAdmin ? managerId : user.id,
      deadline: new Date(deadline).toISOString(),
      note: note.trim() || null,
      items: payloadItems,
    })
      .then((order) => {
        toast.success(`Заказ ${order.number} создан`);
        router.push(`/orders/${order.id}`);
      })
      .catch((e) => {
        setSubmitting(false);
        const msg = e instanceof ApiError ? e.message : "Не удалось создать заказ";
        toast.error(msg);
      });
  }

  if (userLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Spinner size={28} />
      </div>
    );
  }

  if (!canCreate) {
    return (
      <Card>
        <CardBody>
          <p className="text-sm text-brand-slate">{t("auth.forbidden")}</p>
          <Link href="/orders" className="mt-3 inline-block">
            <Button variant="secondary" size="sm">
              <ArrowLeft size={16} />
              {t("nav.orders")}
            </Button>
          </Link>
        </CardBody>
      </Card>
    );
  }

  return (
    <div>
      <PageHeader
        title="Новый заказ"
        subtitle="Заполните реквизиты и табличную часть"
        actions={
          <Link href="/orders">
            <Button variant="ghost" size="sm">
              <ArrowLeft size={16} />
              К списку
            </Button>
          </Link>
        }
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* --- header / reqs --- */}
        <Card className="lg:col-span-1">
          <CardHeader title="Реквизиты" />
          <CardBody className="space-y-4">
            {refsLoading ? (
              <div className="flex justify-center py-6">
                <Spinner size={22} />
              </div>
            ) : (
              <>
                <Select
                  label="Контрагент"
                  placeholder="Выберите контрагента"
                  options={cpOptions}
                  value={counterpartyId}
                  error={errors.counterparty}
                  onChange={(e) => setCounterpartyId(e.target.value)}
                />
                {isAdmin ? (
                  <Select
                    label="Ответственный менеджер"
                    placeholder={
                      managerOptions.length
                        ? "Выберите менеджера"
                        : "Менеджеры не найдены"
                    }
                    options={managerOptions}
                    value={managerId}
                    error={errors.manager}
                    onChange={(e) => setManagerId(e.target.value)}
                  />
                ) : (
                  <Input
                    label="Ответственный менеджер"
                    value={user?.fullName ?? ""}
                    readOnly
                    hint="Менеджер заказа — текущий пользователь"
                  />
                )}
                <Input
                  label="Срок (дедлайн)"
                  type="datetime-local"
                  value={deadline}
                  error={errors.deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                />
                <Input
                  label="Примечание"
                  placeholder="Необязательно"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </>
            )}
          </CardBody>
        </Card>

        {/* --- line items --- */}
        <Card className="lg:col-span-2">
          <CardHeader
            title="Позиции заказа"
            action={
              <Button variant="secondary" size="sm" onClick={addItem}>
                <Plus size={16} />
                Добавить строку
              </Button>
            }
          />
          <CardBody className="space-y-4">
            {errors.items && <p className="text-xs text-red-600">{errors.items}</p>}

            {items.map((it, idx) => (
              <div
                key={it.key}
                className="rounded-lg border border-slate-200 p-3"
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-brand-slate">
                    Строка {idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => removeItem(it.key)}
                    disabled={items.length <= 1}
                    aria-label="Удалить строку"
                    className="flex h-9 w-9 items-center justify-center rounded-lg text-brand-slate hover:bg-slate-100 disabled:opacity-40"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Select
                      label="Изделие"
                      placeholder="Выберите изделие"
                      options={productOptions}
                      value={it.productId}
                      onChange={(e) => updateItem(it.key, { productId: e.target.value })}
                    />
                  </div>
                  <Input
                    label={`Кол-во (${productUnit(it.productId)})`}
                    type="number"
                    min={1}
                    step={1}
                    value={it.qty}
                    onChange={(e) => updateItem(it.key, { qty: e.target.value })}
                  />
                  <Input
                    label="Цена за ед., ₸"
                    type="number"
                    min={0}
                    step="0.01"
                    value={it.unitPrice}
                    onChange={(e) => updateItem(it.key, { unitPrice: e.target.value })}
                  />
                  <Input
                    label="Чертёж №"
                    placeholder="Необязательно"
                    value={it.drawingNo}
                    onChange={(e) => updateItem(it.key, { drawingNo: e.target.value })}
                  />
                  <Input
                    label="Спецификация"
                    placeholder="Текст или JSON"
                    value={it.spec}
                    onChange={(e) => updateItem(it.key, { spec: e.target.value })}
                  />
                </div>

                <div className="mt-2 text-right text-sm">
                  <span className="text-brand-slate">Сумма строки: </span>
                  <span className="font-medium text-brand-navy">
                    {formatMoney(rowAmount(it))}
                  </span>
                </div>
              </div>
            ))}

            <div className="flex items-center justify-between border-t border-slate-100 pt-3">
              <span className="text-sm font-medium text-brand-slate">Итого</span>
              <span className="text-lg font-semibold text-brand-navy">
                {formatMoney(grandTotal)}
              </span>
            </div>

            <div className="flex justify-end gap-2">
              <Link href="/orders">
                <Button variant="secondary" disabled={submitting}>
                  {t("common.cancel")}
                </Button>
              </Link>
              <Button onClick={submit} loading={submitting} disabled={refsLoading}>
                {t("common.save")}
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
