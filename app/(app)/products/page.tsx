"use client";

import { useState } from "react";
import { Plus, AlertTriangle, Pencil, Search, Layers, Trash2 } from "lucide-react";
import { apiList, apiPost, apiPatch, apiDelete, formatNumber, ApiError } from "@/lib/api";
import { useLocale } from "@/lib/i18n/client";
import { useCurrentUser } from "@/components/AppShell";
import {
  Card,
  CardBody,
  PageHeader,
  Table,
  Badge,
  Button,
  Input,
  Select,
  Modal,
  EmptyState,
  Spinner,
  useToast,
  type Column,
} from "@/components/ui";
import type { ProductRow } from "../orders/_types";

interface BomLineRow {
  id: string;
  stockItemId: string;
  stockItemCode: string;
  stockItemName: string;
  unit: string;
  qtyPerUnit: number;
  note: string | null;
}

interface StockItemRow {
  id: string;
  code: string;
  name: string;
  unit: string;
}

interface FormState {
  code: string;
  name: string;
  unit: string;
  drawingNo: string;
}

function emptyForm(): FormState {
  return { code: "", name: "", unit: "шт", drawingNo: "" };
}

export default function ProductsPage() {
  const { t } = useLocale();
  const toast = useToast();
  const { user } = useCurrentUser();
  const canEdit = user?.role === "TECHNOLOGIST" || user?.role === "ADMIN";

  const [rows, setRows] = useState<ProductRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [search, setSearch] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  // ---- BOM (Bill of Materials) modal state ----
  const [bomProduct, setBomProduct] = useState<ProductRow | null>(null);
  const [bomLines, setBomLines] = useState<BomLineRow[]>([]);
  const [bomLoading, setBomLoading] = useState(false);
  const [stockItems, setStockItems] = useState<StockItemRow[]>([]);
  const [bomStockId, setBomStockId] = useState("");
  const [bomQty, setBomQty] = useState("");
  const [bomAdding, setBomAdding] = useState(false);

  function loadBom(productId: string) {
    setBomLoading(true);
    apiList<BomLineRow>(`/products/${productId}/bom`)
      .then((res) => setBomLines(res.items))
      .catch(() => toast.error("Не удалось загрузить спецификацию"))
      .finally(() => setBomLoading(false));
  }

  function openBom(product: ProductRow) {
    setBomProduct(product);
    setBomLines([]);
    setBomStockId("");
    setBomQty("");
    loadBom(product.id);
    if (stockItems.length === 0) {
      apiList<StockItemRow>("/stock")
        .then((res) => setStockItems(res.items))
        .catch(() => undefined);
    }
  }

  function addBomLine() {
    if (!bomProduct) return;
    const qty = Number(bomQty.replace(",", "."));
    if (!bomStockId) {
      toast.error("Выберите материал");
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error("Норма расхода должна быть больше нуля");
      return;
    }
    setBomAdding(true);
    apiPost(`/products/${bomProduct.id}/bom`, { stockItemId: bomStockId, qtyPerUnit: qty })
      .then(() => {
        toast.success("Строка добавлена");
        setBomStockId("");
        setBomQty("");
        loadBom(bomProduct.id);
      })
      .catch((e) => toast.error(e instanceof ApiError ? e.message : "Не удалось сохранить"))
      .finally(() => setBomAdding(false));
  }

  function removeBomLine(lineId: string) {
    if (!bomProduct) return;
    apiDelete(`/products/${bomProduct.id}/bom/${lineId}`)
      .then(() => {
        toast.success("Строка удалена");
        loadBom(bomProduct.id);
      })
      .catch((e) => toast.error(e instanceof ApiError ? e.message : "Не удалось удалить"));
  }

  function load(q = "") {
    setLoading(true);
    setError(false);
    const params = q ? `?q=${encodeURIComponent(q)}` : "";
    apiList<ProductRow>(`/products${params}`)
      .then((res) => {
        setRows(res.items);
        setLoading(false);
      })
      .catch(() => {
        setError(true);
        setLoading(false);
      });
  }

  if (!loaded && typeof window !== "undefined") {
    setLoaded(true);
    load();
  }

  function openCreate() {
    setEditingId(null);
    setForm(emptyForm());
    setErrors({});
    setModalOpen(true);
  }

  function openEdit(row: ProductRow) {
    setEditingId(row.id);
    setForm({
      code: row.code,
      name: row.name,
      unit: row.unit,
      drawingNo: row.drawingNo ?? "",
    });
    setErrors({});
    setModalOpen(true);
  }

  function set<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function save() {
    const errs: Record<string, string> = {};
    if (!form.code.trim()) errs.code = "Укажите код";
    if (!form.name.trim()) errs.name = "Укажите наименование";
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    const body = {
      code: form.code.trim(),
      name: form.name.trim(),
      unit: form.unit.trim() || "шт",
      drawingNo: form.drawingNo.trim() || null,
    };
    // On edit the code is immutable to avoid duplicate-key churn.
    const editBody = { name: body.name, unit: body.unit, drawingNo: body.drawingNo };
    const req = editingId
      ? apiPatch(`/products/${editingId}`, editBody)
      : apiPost("/products", body);
    req
      .then(() => {
        toast.success(editingId ? "Изделие обновлено" : "Изделие создано");
        setSaving(false);
        setModalOpen(false);
        load(search.trim());
      })
      .catch((e) => {
        setSaving(false);
        toast.error(e instanceof ApiError ? e.message : "Не удалось сохранить");
      });
  }

  const columns: Column<ProductRow>[] = [
    {
      key: "code",
      header: "Код",
      cell: (p) => <span className="font-medium text-brand-navy">{p.code}</span>,
    },
    { key: "name", header: "Наименование", cell: (p) => p.name },
    { key: "unit", header: "Ед.", cell: (p) => p.unit },
    { key: "drawing", header: "Чертёж", cell: (p) => p.drawingNo || "—" },
    {
      key: "active",
      header: "Статус",
      cell: (p) =>
        p.isActive === false ? (
          <Badge tone="grey">Архив</Badge>
        ) : (
          <Badge tone="green">Активно</Badge>
        ),
    },
    {
      key: "actions",
      header: "",
      align: "right" as const,
      cell: (p: ProductRow) => (
        <div className="flex items-center justify-end gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => openBom(p)}
            aria-label="Спецификация (BOM)"
            title="Спецификация материалов"
          >
            <Layers size={16} />
          </Button>
          {canEdit && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => openEdit(p)}
              aria-label="Редактировать"
            >
              <Pencil size={16} />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Изделия"
        subtitle="Каталог номенклатуры"
        actions={
          canEdit ? (
            <Button onClick={openCreate}>
              <Plus size={18} />
              Добавить
            </Button>
          ) : null
        }
      />

      <Card className="mb-4">
        <CardBody className="flex items-end gap-2">
          <div className="flex-1">
            <Input
              label={t("common.search")}
              placeholder="Код или наименование"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") load(search.trim());
              }}
            />
          </div>
          <Button variant="secondary" onClick={() => load(search.trim())}>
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
                <Button variant="secondary" size="sm" onClick={() => load(search.trim())}>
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
              empty={<EmptyState title={t("common.empty")} />}
            />
          )}
        </CardBody>
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => (saving ? undefined : setModalOpen(false))}
        title={editingId ? "Редактировать изделие" : "Новое изделие"}
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>
              {t("common.cancel")}
            </Button>
            <Button onClick={save} loading={saving}>
              {t("common.save")}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Код"
            value={form.code}
            error={errors.code}
            disabled={editingId !== null}
            hint={editingId ? "Код изменить нельзя" : undefined}
            onChange={(e) => set("code", e.target.value)}
          />
          <Input label="Ед. изм." value={form.unit} onChange={(e) => set("unit", e.target.value)} />
          <div className="sm:col-span-2">
            <Input
              label="Наименование"
              value={form.name}
              error={errors.name}
              onChange={(e) => set("name", e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <Input
              label="Чертёж №"
              value={form.drawingNo}
              onChange={(e) => set("drawingNo", e.target.value)}
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={bomProduct !== null}
        onClose={() => setBomProduct(null)}
        title={bomProduct ? `Спецификация — ${bomProduct.code}` : "Спецификация"}
        footer={
          <Button variant="secondary" onClick={() => setBomProduct(null)}>
            {t("common.close")}
          </Button>
        }
      >
        <p className="mb-3 text-sm text-slate-500">
          Нормы расхода материалов на 1 единицу изделия. По ним резервируется ТМЦ при
          запуске заказа в работу.
        </p>

        {bomLoading ? (
          <div className="flex justify-center py-8">
            <Spinner />
          </div>
        ) : bomLines.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-sm text-slate-400">
            Спецификация пуста
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2 font-medium">Материал</th>
                  <th className="px-3 py-2 text-right font-medium">Норма / ед.</th>
                  {canEdit && <th className="px-3 py-2"></th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bomLines.map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-2">
                      <div className="font-medium text-brand-navy">{l.stockItemCode}</div>
                      <div className="text-xs text-slate-500">{l.stockItemName}</div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {formatNumber(l.qtyPerUnit)} {l.unit}
                    </td>
                    {canEdit && (
                      <td className="px-3 py-2 text-right">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => removeBomLine(l.id)}
                          aria-label="Удалить строку"
                        >
                          <Trash2 size={15} className="text-red-500" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {canEdit && (
          <div className="mt-4 flex items-end gap-2 border-t border-slate-100 pt-4">
            <div className="flex-1">
              <Select
                label="Материал"
                placeholder="Выберите ТМЦ"
                value={bomStockId}
                onChange={(e) => setBomStockId(e.target.value)}
                options={stockItems.map((s) => ({
                  value: s.id,
                  label: `${s.code} — ${s.name}`,
                }))}
              />
            </div>
            <div className="w-28">
              <Input
                label="Норма / ед."
                inputMode="decimal"
                value={bomQty}
                onChange={(e) => setBomQty(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") addBomLine();
                }}
              />
            </div>
            <Button onClick={addBomLine} loading={bomAdding}>
              <Plus size={16} />
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
