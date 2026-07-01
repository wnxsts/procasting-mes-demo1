"use client";

import { useMemo, useState } from "react";
import {
  SlidersHorizontal,
  Plus,
  Trash2,
  AlertTriangle,
  ListChecks,
} from "lucide-react";
import { apiList, apiPost, formatDate, ApiError } from "@/lib/api";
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
  Modal,
  EmptyState,
  useToast,
  type Column,
  type SelectOption,
} from "@/components/ui";
import {
  parseChecklist,
  type ChecklistField,
  type ChecklistFieldType,
} from "../_lib";

// ----------------------------- data shapes -----------------------------------

interface Checkpoint {
  id: string;
  name: string;
  isMandatory: boolean;
  checklistTemplate: unknown;
  workCenter: { id: string; name: string; kind: string } | null;
  createdAt: string;
}

interface WorkCenterLookup {
  id: string;
  name: string;
  kind: string;
  nominalCapacityMinPerDay: number;
}

interface FieldDraft {
  uid: number;
  type: ChecklistFieldType;
  label: string;
  unit: string;
  min: string;
  max: string;
}

const ROLES_ALLOWED = ["TECHNOLOGIST", "ADMIN"];

export default function CheckpointsPage() {
  const { user } = useCurrentUser();
  const toast = useToast();

  const [rows, setRows] = useState<Checkpoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);

  // work centers from the dedicated lookup endpoint
  const [wcLookup, setWcLookup] = useState<{ id: string; name: string }[]>([]);

  const [modalOpen, setModalOpen] = useState(false);

  function load() {
    setLoading(true);
    setError(false);
    apiList<Checkpoint>("/qc/checkpoints")
      .then((res) => {
        setRows(res.items);
        setLoading(false);
      })
      .catch(() => {
        setError(true);
        setLoading(false);
      });
    // Work-center options from the dedicated lookup endpoint.
    apiList<WorkCenterLookup>("/work-centers")
      .then((res) =>
        setWcLookup(res.items.map((w) => ({ id: w.id, name: w.name }))),
      )
      .catch(() => setWcLookup([]));
  }

  if (!loaded && typeof window !== "undefined") {
    setLoaded(true);
    load();
  }

  // Work centers from the lookup endpoint, merged with any referenced by
  // existing checkpoints (dedup) so stale rows still render a label.
  const workCenters = useMemo(() => {
    const map = new Map<string, string>();
    wcLookup.forEach((w) => map.set(w.id, w.name));
    rows.forEach((r) => {
      if (r.workCenter) map.set(r.workCenter.id, r.workCenter.name);
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [wcLookup, rows]);

  const role = user?.role;
  const allowed = role != null && ROLES_ALLOWED.includes(role);
  if (!allowed) {
    return (
      <Card>
        <CardBody>
          <EmptyState
            icon={SlidersHorizontal}
            title="Доступ ограничен"
            description="Управление контрольными точками доступно технологу и администратору."
          />
        </CardBody>
      </Card>
    );
  }

  const columns: Column<Checkpoint>[] = [
    {
      key: "wc",
      header: "Участок",
      cell: (r) => r.workCenter?.name ?? "—",
    },
    {
      key: "name",
      header: "Контрольная точка",
      cell: (r) => <span className="font-medium text-brand-navy">{r.name}</span>,
    },
    {
      key: "mandatory",
      header: "Обязательность",
      cell: (r) =>
        r.isMandatory ? (
          <Badge tone="orange">Обязательная</Badge>
        ) : (
          <Badge tone="grey">Необязательная</Badge>
        ),
    },
    {
      key: "fields",
      header: "Полей в чек-листе",
      align: "right",
      cell: (r) => {
        const n = parseChecklist(r.checklistTemplate).length;
        return (
          <span className="inline-flex items-center gap-1 text-brand-slate">
            <ListChecks size={14} /> {n}
          </span>
        );
      },
    },
    {
      key: "created",
      header: "Создана",
      cell: (r) => formatDate(r.createdAt),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Контрольные точки"
        subtitle="Параметры контроля качества по участкам: что и в каких допусках проверять."
        actions={
          <Button variant="primary" onClick={() => setModalOpen(true)}>
            <Plus size={16} /> Новая точка
          </Button>
        }
      />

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
                    icon={SlidersHorizontal}
                    title="Точек контроля нет"
                    description="Добавьте контрольную точку для участка."
                  />
                }
              />
            )}
          </div>
        </CardBody>
      </Card>

      <CreateModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        workCenters={workCenters}
        onCreated={() => {
          setModalOpen(false);
          toast.success("Контрольная точка создана");
          load();
        }}
      />
    </div>
  );
}

// ------------------------------- create modal --------------------------------

function CreateModal({
  open,
  onClose,
  workCenters,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  workCenters: { id: string; name: string }[];
  onCreated: () => void;
}) {
  const toast = useToast();

  const [workCenterId, setWorkCenterId] = useState("");
  const [name, setName] = useState("");
  const [isMandatory, setIsMandatory] = useState(true);
  const [fields, setFields] = useState<FieldDraft[]>([]);
  const [seq, setSeq] = useState(0);
  const [saving, setSaving] = useState(false);

  const wcOptions: SelectOption[] = workCenters.map((w) => ({
    value: w.id,
    label: w.name,
  }));

  function reset() {
    setWorkCenterId("");
    setName("");
    setIsMandatory(true);
    setFields([]);
    setSeq(0);
  }

  function addField(type: ChecklistFieldType) {
    setSeq((s) => s + 1);
    setFields((prev) => [
      ...prev,
      { uid: seq + 1, type, label: "", unit: "", min: "", max: "" },
    ]);
  }

  function updateField(uid: number, patch: Partial<FieldDraft>) {
    setFields((prev) => prev.map((f) => (f.uid === uid ? { ...f, ...patch } : f)));
  }

  function removeField(uid: number) {
    setFields((prev) => prev.filter((f) => f.uid !== uid));
  }

  function buildTemplate(): { fields: ChecklistField[] } {
    return {
      fields: fields.map((f, i) => {
        const key =
          f.label
            .trim()
            .toLowerCase()
            .replace(/[^a-zа-я0-9]+/gi, "_")
            .replace(/^_+|_+$/g, "") || `field_${i + 1}`;
        if (f.type === "binary") {
          return { key, label: f.label.trim() || key, type: "binary" as const };
        }
        return {
          key,
          label: f.label.trim() || key,
          type: "tolerance" as const,
          unit: f.unit.trim() || null,
          min: f.min === "" ? null : Number(f.min),
          max: f.max === "" ? null : Number(f.max),
        };
      }),
    };
  }

  function submit() {
    if (!workCenterId) {
      toast.error("Выберите участок");
      return;
    }
    if (!name.trim()) {
      toast.error("Укажите название контрольной точки");
      return;
    }
    if (fields.some((f) => !f.label.trim())) {
      toast.error("У каждого поля чек-листа должна быть подпись");
      return;
    }
    setSaving(true);
    apiPost("/qc/checkpoints", {
      workCenterId,
      name: name.trim(),
      isMandatory,
      checklistTemplate: buildTemplate(),
    })
      .then(() => {
        setSaving(false);
        reset();
        onCreated();
      })
      .catch((e) => {
        setSaving(false);
        toast.error(e instanceof ApiError ? e.message : "Не удалось создать точку");
      });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Новая контрольная точка"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Отмена
          </Button>
          <Button variant="primary" loading={saving} onClick={submit}>
            Создать
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Select
          label="Участок"
          placeholder={wcOptions.length ? "Выберите участок" : "Участки не найдены"}
          options={wcOptions}
          value={workCenterId}
          onChange={(e) => setWorkCenterId(e.target.value)}
        />
        <Input
          label="Название"
          placeholder="Напр.: Контроль геометрии после сварки"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <label className="flex items-center gap-2 text-sm text-brand-navy">
          <input
            type="checkbox"
            checked={isMandatory}
            onChange={(e) => setIsMandatory(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-brand-accent focus:ring-brand-accent"
          />
          Обязательная контрольная точка
        </label>

        <div>
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium text-brand-navy">Чек-лист</span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => addField("tolerance")}>
                <Plus size={14} /> Допуск
              </Button>
              <Button size="sm" variant="secondary" onClick={() => addField("binary")}>
                <Plus size={14} /> Да/Нет
              </Button>
            </div>
          </div>

          {fields.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-brand-slate">
              Добавьте поля чек-листа: «Допуск» — число с диапазоном min…max,
              «Да/Нет» — бинарная проверка соответствия.
            </p>
          ) : (
            <div className="space-y-3">
              {fields.map((f) => (
                <div key={f.uid} className="rounded-lg border border-slate-200 p-3">
                  <div className="mb-3 flex items-center justify-between">
                    <Badge tone={f.type === "binary" ? "blue" : "purple"}>
                      {f.type === "binary" ? "Да / Нет" : "Допуск (число)"}
                    </Badge>
                    <button
                      type="button"
                      onClick={() => removeField(f.uid)}
                      aria-label="Удалить поле"
                      className="text-brand-slate hover:text-red-600"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                  <Input
                    label="Подпись поля"
                    placeholder="Напр.: Длина изделия"
                    value={f.label}
                    onChange={(e) => updateField(f.uid, { label: e.target.value })}
                  />
                  {f.type === "tolerance" && (
                    <div className="mt-3 grid grid-cols-3 gap-3">
                      <Input
                        label="Ед. изм."
                        placeholder="мм"
                        value={f.unit}
                        onChange={(e) => updateField(f.uid, { unit: e.target.value })}
                      />
                      <Input
                        type="number"
                        label="Min"
                        value={f.min}
                        onChange={(e) => updateField(f.uid, { min: e.target.value })}
                      />
                      <Input
                        type="number"
                        label="Max"
                        value={f.max}
                        onChange={(e) => updateField(f.uid, { max: e.target.value })}
                      />
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
