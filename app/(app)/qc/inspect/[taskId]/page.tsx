"use client";

import { use, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  Trash2,
  Plus,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  Unlock,
} from "lucide-react";
import { apiGet, apiPatch, apiPost, formatDateTime, ApiError } from "@/lib/api";
import { useCurrentUser } from "@/components/AppShell";
import { useLocale } from "@/lib/i18n/client";
import {
  Card,
  CardHeader,
  CardBody,
  PageHeader,
  Button,
  Input,
  Select,
  Badge,
  Spinner,
  EmptyState,
  useToast,
  type SelectOption,
} from "@/components/ui";
import {
  parseChecklist,
  isOutOfTolerance,
  readBridge,
  clearBridge,
  RESULT_META,
  DEFECT_TYPES,
  DEFECT_TYPE_LABEL,
  qcResultKey,
  type ChecklistField,
  type QcResult,
  type DefectType,
} from "../../_lib";

// ----------------------------- data shapes -----------------------------------

interface TaskDetail {
  id: string;
  seq: number;
  status: string;
  orderItem: {
    qty: number;
    drawingNo: string | null;
    product: { code: string; name: string; unit: string };
    order: { number: string };
  };
  workCenter: { name: string } | null;
  inspections: Array<{
    id: string;
    result: QcResult | null;
    overrideReason: string | null;
    passedAt: string | null;
    createdAt: string;
    checkpoint: { id: string; name: string; isMandatory: boolean };
    inspector: { id: string; fullName: string } | null;
  }>;
}

interface DefectDraft {
  uid: number;
  type: DefectType;
  description: string;
}

const RESULT_ORDER: QcResult[] = [
  "PASS",
  "FAIL_REWORK",
  "FAIL_SCRAP",
  "CONDITIONAL",
];

export default function InspectPage({
  params,
}: {
  params: Promise<{ taskId: string }>;
}) {
  const { taskId } = use(params);
  const { user } = useCurrentUser();
  const { t } = useLocale();
  const router = useRouter();
  const toast = useToast();

  const [task, setTask] = useState<TaskDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);

  // The open inspection we are filling in (from the bridge or task detail).
  const [inspectionId, setInspectionId] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<ChecklistField[]>([]);
  const [checkpointName, setCheckpointName] = useState("");

  // Form state.
  const [values, setValues] = useState<Record<string, string>>({});
  const [photos, setPhotos] = useState<string[]>([]);
  const [result, setResult] = useState<QcResult | null>(null);
  const [defects, setDefects] = useState<DefectDraft[]>([]);
  const [defectSeq, setDefectSeq] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const canInspect = user?.role === "QC";
  const canOverride =
    user?.role === "DIRECTOR" || user?.role === "TECHNOLOGIST";

  function load() {
    setLoading(true);
    setError(false);
    apiGet<TaskDetail>(`/tasks/${taskId}`)
      .then((data) => {
        setTask(data);
        // Resolve the open inspection: prefer the bridge, else the latest
        // unfinished inspection on the task (e.g. after a page reload).
        const bridge = readBridge(taskId);
        const open = data.inspections.find((i) => i.result === null);
        const insp = bridge?.inspectionId ?? open?.id ?? null;
        setInspectionId(insp);
        const cp =
          bridge?.checkpointName ||
          open?.checkpoint.name ||
          data.inspections[0]?.checkpoint.name ||
          "";
        setCheckpointName(cp);
        setChecklist(parseChecklist(bridge?.checklistTemplate));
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

  const conditionalInspection = useMemo(
    () => task?.inspections.find((i) => i.result === "CONDITIONAL") ?? null,
    [task],
  );

  // ----- field handlers -----

  function setField(key: string, v: string) {
    setValues((prev) => ({ ...prev, [key]: v }));
  }

  function onPickPhotos(files: FileList | null) {
    if (!files || files.length === 0) return;
    Array.from(files).forEach((file) => {
      const reader = new FileReader();
      reader.onload = () => {
        const url = typeof reader.result === "string" ? reader.result : null;
        // Temporary: store the photo as a data URL inline until the media
        // upload endpoint lands in module M3.
        if (url) setPhotos((prev) => [...prev, url]);
      };
      reader.readAsDataURL(file);
    });
  }

  function removePhoto(idx: number) {
    setPhotos((prev) => prev.filter((_, i) => i !== idx));
  }

  function addDefect() {
    setDefectSeq((s) => s + 1);
    setDefects((prev) => [
      ...prev,
      { uid: defectSeq + 1, type: "DIMENSIONAL", description: "" },
    ]);
  }

  function updateDefect(uid: number, patch: Partial<DefectDraft>) {
    setDefects((prev) =>
      prev.map((d) => (d.uid === uid ? { ...d, ...patch } : d)),
    );
  }

  function removeDefect(uid: number) {
    setDefects((prev) => prev.filter((d) => d.uid !== uid));
  }

  // Build the measurements Json from the checklist + free-form values.
  function buildMeasurements(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    if (checklist.length > 0) {
      checklist.forEach((f) => {
        const raw = values[f.key] ?? "";
        if (f.type === "binary") {
          out[f.key] = raw === "true";
        } else {
          const n = raw === "" ? null : Number(raw);
          out[f.key] = Number.isFinite(n as number) ? n : raw || null;
        }
      });
    } else {
      // No template available — keep the free-form note under a known key.
      const note = values.__note ?? "";
      if (note.trim()) out.note = note.trim();
    }
    return out;
  }

  const isFail = result === "FAIL_REWORK" || result === "FAIL_SCRAP";

  function submit() {
    if (!inspectionId) {
      toast.error("Открытая инспекция не найдена. Откройте её из очереди ОТК.");
      return;
    }
    if (!result) {
      toast.error("Выберите результат инспекции");
      return;
    }
    if (result === "PASS" && photos.length === 0) {
      toast.error("Добавьте фото для прохождения");
      return;
    }
    if (isFail && defects.some((d) => !d.description.trim())) {
      toast.error("Опишите каждый дефект");
      return;
    }

    setSubmitting(true);
    apiPatch(`/inspections/${inspectionId}`, {
      measurements: buildMeasurements(),
      result,
      defects: isFail
        ? defects.map((d) => ({ type: d.type, description: d.description.trim() }))
        : undefined,
      photoUrls: photos.length > 0 ? photos : undefined,
    })
      .then(() => {
        clearBridge(taskId);
        toast.success(
          result === "PASS"
            ? "Инспекция принята — изделие идёт дальше"
            : result === "CONDITIONAL"
              ? "Условный пропуск зафиксирован — ожидает разрешения"
              : "Вердикт сохранён",
        );
        router.push("/qc");
      })
      .catch((e) => {
        setSubmitting(false);
        if (e instanceof ApiError) {
          if (e.code === "PHOTO_REQUIRED") {
            toast.error("Добавьте фото для прохождения");
            return;
          }
          toast.error(e.message);
          return;
        }
        toast.error("Не удалось сохранить вердикт");
      });
  }

  // ----- override (CONDITIONAL) -----

  const [overrideReason, setOverrideReason] = useState("");
  const [overriding, setOverriding] = useState(false);

  function applyOverride() {
    if (!conditionalInspection) return;
    if (!overrideReason.trim()) {
      toast.error("Укажите причину разрешения");
      return;
    }
    setOverriding(true);
    apiPost(`/inspections/${conditionalInspection.id}/override`, {
      reason: overrideReason.trim(),
    })
      .then(() => {
        toast.success("Условный пропуск разрешён — изделие идёт дальше");
        router.push("/qc");
      })
      .catch((e) => {
        setOverriding(false);
        toast.error(e instanceof ApiError ? e.message : "Не удалось разрешить");
      });
  }

  // ----- render -----

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Spinner size={28} />
      </div>
    );
  }

  if (error || !task) {
    return (
      <Card>
        <CardBody>
          <EmptyState
            icon={AlertTriangle}
            title="Не удалось загрузить задачу"
            action={
              <Button variant="secondary" size="sm" onClick={load}>
                Повторить
              </Button>
            }
          />
        </CardBody>
      </Card>
    );
  }

  const defectTypeOptions: SelectOption[] = DEFECT_TYPES.map((dt) => ({
    value: dt,
    label: DEFECT_TYPE_LABEL[dt],
  }));

  // Already-resolved (closed, non-conditional) inspection — read-only notice.
  const closed = task.inspections.find(
    (i) => i.result != null && i.result !== "CONDITIONAL",
  );
  const formDisabled = !canInspect || task.status !== "QC_HOLD" || !inspectionId;

  return (
    <div>
      <PageHeader
        title={`Инспекция · задача № ${task.seq}`}
        subtitle={`${task.orderItem.order.number} · ${task.orderItem.product.code} — ${task.orderItem.product.name}`}
        actions={
          <Button variant="ghost" size="sm" onClick={() => router.push("/qc")}>
            <ArrowLeft size={16} /> К очереди
          </Button>
        }
      />

      {/* Context strip */}
      <Card className="mb-6">
        <CardBody className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Meta label="Участок" value={task.workCenter?.name ?? "—"} />
          <Meta label="Кол-во" value={`${task.orderItem.qty} ${task.orderItem.product.unit}`} />
          <Meta label="Чертёж" value={task.orderItem.drawingNo ?? "—"} />
          <Meta
            label="Контрольная точка"
            value={checkpointName ? <Badge tone="orange">{checkpointName}</Badge> : "—"}
          />
        </CardBody>
      </Card>

      {/* Already closed */}
      {closed && (
        <Card className="mb-6">
          <CardBody className="flex items-center gap-3">
            <CheckCircle2 className="text-green-600" size={22} />
            <div className="text-sm text-brand-navy">
              Инспекция уже закрыта с вердиктом{" "}
              <strong>{t(qcResultKey(closed.result as QcResult))}</strong>
              {closed.inspector ? ` · ${closed.inspector.fullName}` : ""}
              {closed.passedAt ? ` · ${formatDateTime(closed.passedAt)}` : ""}.
            </div>
          </CardBody>
        </Card>
      )}

      {/* CONDITIONAL override section */}
      {conditionalInspection && (
        <Card className="mb-6 border-orange-200">
          <CardHeader title="Условный пропуск — разрешение (override)" />
          <CardBody>
            <p className="mb-3 text-sm text-brand-slate">
              Инспекция вынесена как «условно годен» и удерживает задачу на
              контроле. Разрешить пропуск может директор или технолог — с
              обязательным указанием причины.
            </p>
            {conditionalInspection.overrideReason ? (
              <div className="rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800">
                Уже разрешено: {conditionalInspection.overrideReason}
              </div>
            ) : canOverride ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <Input
                  label="Причина разрешения"
                  placeholder="Напр.: отклонение в пределах согласованного допуска"
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  className="flex-1"
                />
                <Button
                  variant="primary"
                  loading={overriding}
                  onClick={applyOverride}
                >
                  <Unlock size={16} /> Разрешить
                </Button>
              </div>
            ) : (
              <p className="text-sm text-brand-slate">
                Разрешение доступно только директору и технологу.
              </p>
            )}
          </CardBody>
        </Card>
      )}

      {/* Inspection form (only when there is an open inspection to fill) */}
      {!conditionalInspection && !closed && (
        <>
          {formDisabled && (
            <Card className="mb-6">
              <CardBody className="flex items-center gap-3 text-sm text-brand-slate">
                <ShieldCheck size={20} />
                {!canInspect
                  ? "Заполнять инспекцию может только контролёр ОТК."
                  : task.status !== "QC_HOLD"
                    ? "Задача не находится на контроле — инспекция недоступна."
                    : "Открытая инспекция не найдена. Откройте её из очереди ОТК."}
              </CardBody>
            </Card>
          )}

          {/* Checklist */}
          <Card className="mb-6">
            <CardHeader title="Чек-лист" />
            <CardBody>
              {checklist.length === 0 ? (
                <div>
                  <p className="mb-3 text-sm text-brand-slate">
                    Шаблон чек-листа недоступен — заполните общие замечания по
                    результатам замеров.
                  </p>
                  <Input
                    label="Замеры / замечания"
                    placeholder="Свободная запись"
                    value={values.__note ?? ""}
                    onChange={(e) => setField("__note", e.target.value)}
                    disabled={formDisabled}
                  />
                </div>
              ) : (
                <div className="space-y-4">
                  {checklist.map((f) => (
                    <ChecklistRow
                      key={f.key}
                      field={f}
                      value={values[f.key] ?? ""}
                      disabled={formDisabled}
                      onChange={(v) => setField(f.key, v)}
                    />
                  ))}
                </div>
              )}
            </CardBody>
          </Card>

          {/* Photo capture */}
          <Card className="mb-6">
            <CardHeader title="Фотофиксация" />
            <CardBody>
              <p className="mb-3 text-sm text-brand-slate">
                Минимум одно фото обязательно для вердикта «Годен».
              </p>
              <div className="flex flex-wrap gap-3">
                {photos.map((src, i) => (
                  <div
                    key={i}
                    className="relative h-24 w-24 overflow-hidden rounded-lg border border-slate-200"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={src} alt={`Фото ${i + 1}`} className="h-full w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => removePhoto(i)}
                      aria-label="Удалить фото"
                      className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-white/90 text-red-600 shadow"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
                <label
                  className="flex h-24 w-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 text-brand-slate hover:border-brand-accent hover:text-brand-accent"
                >
                  <Camera size={20} />
                  <span className="text-xs">Добавить</span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    multiple
                    className="hidden"
                    disabled={formDisabled}
                    onChange={(e) => onPickPhotos(e.target.files)}
                  />
                </label>
              </div>
            </CardBody>
          </Card>

          {/* Result selector */}
          <Card className="mb-6">
            <CardHeader title="Результат инспекции" />
            <CardBody>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {RESULT_ORDER.map((r) => {
                  const meta = RESULT_META[r];
                  const active = result === r;
                  return (
                    <button
                      key={r}
                      type="button"
                      disabled={formDisabled}
                      onClick={() => setResult(r)}
                      className={[
                        "rounded-lg border p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60",
                        active
                          ? "border-brand-accent bg-brand-accent/5 ring-2 ring-brand-accent/30"
                          : "border-slate-200 hover:border-brand-accent/50",
                      ].join(" ")}
                    >
                      <div className="mb-1 flex items-center gap-2">
                        <Badge tone={meta.tone}>{t(qcResultKey(r))}</Badge>
                      </div>
                      <p className="text-xs text-brand-slate">{meta.effect}</p>
                    </button>
                  );
                })}
              </div>
            </CardBody>
          </Card>

          {/* Defects (failure verdicts) */}
          {isFail && (
            <Card className="mb-6 border-red-200">
              <CardHeader
                title="Несоответствия (дефекты)"
                action={
                  <Button size="sm" variant="secondary" onClick={addDefect} disabled={formDisabled}>
                    <Plus size={16} /> Добавить
                  </Button>
                }
              />
              <CardBody>
                {defects.length === 0 ? (
                  <p className="text-sm text-brand-slate">
                    Добавьте хотя бы один дефект с описанием.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {defects.map((d) => (
                      <div
                        key={d.uid}
                        className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-end"
                      >
                        <div className="sm:w-48">
                          <Select
                            label="Тип"
                            options={defectTypeOptions}
                            value={d.type}
                            disabled={formDisabled}
                            onChange={(e) =>
                              updateDefect(d.uid, { type: e.target.value as DefectType })
                            }
                          />
                        </div>
                        <Input
                          label="Описание"
                          placeholder="Что не так"
                          className="flex-1"
                          value={d.description}
                          disabled={formDisabled}
                          onChange={(e) => updateDefect(d.uid, { description: e.target.value })}
                        />
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => removeDefect(d.uid)}
                          aria-label="Удалить дефект"
                        >
                          <Trash2 size={16} />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </CardBody>
            </Card>
          )}

          {/* Submit bar */}
          <div className="sticky bottom-0 -mx-4 flex items-center justify-between gap-3 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
            <div className="text-xs text-brand-slate">
              {result ? (
                <span>
                  Вердикт: <strong>{t(qcResultKey(result))}</strong> — {RESULT_META[result].effect}
                </span>
              ) : (
                "Выберите результат инспекции."
              )}
            </div>
            <Button
              variant="primary"
              loading={submitting}
              disabled={formDisabled || !result}
              onClick={submit}
            >
              Сохранить вердикт
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

// ------------------------------- subcomponents -------------------------------

function Meta({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-medium text-brand-slate">{label}</p>
      <p className="mt-0.5 text-sm font-medium text-brand-navy">{value}</p>
    </div>
  );
}

function ChecklistRow({
  field,
  value,
  disabled,
  onChange,
}: {
  field: ChecklistField;
  value: string;
  disabled: boolean;
  onChange: (v: string) => void;
}) {
  if (field.type === "binary") {
    const yes = value === "true";
    const no = value === "false";
    return (
      <div className="flex flex-col gap-2 border-b border-slate-100 pb-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-sm font-medium text-brand-navy">{field.label}</span>
        <div className="inline-flex overflow-hidden rounded-lg border border-slate-200">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange("true")}
            className={[
              "min-h-[40px] px-4 text-sm font-medium transition-colors disabled:opacity-60",
              yes ? "bg-green-600 text-white" : "bg-white text-brand-slate hover:bg-slate-50",
            ].join(" ")}
          >
            Соответствует
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onChange("false")}
            className={[
              "min-h-[40px] border-l border-slate-200 px-4 text-sm font-medium transition-colors disabled:opacity-60",
              no ? "bg-red-600 text-white" : "bg-white text-brand-slate hover:bg-slate-50",
            ].join(" ")}
          >
            Не соответствует
          </button>
        </div>
      </div>
    );
  }

  // tolerance
  const num = value === "" ? null : Number(value);
  const out = isOutOfTolerance(field, num);
  const tol =
    field.min != null || field.max != null
      ? `допуск ${field.min ?? "−∞"}…${field.max ?? "+∞"}${field.unit ? ` ${field.unit}` : ""}`
      : field.unit
        ? field.unit
        : "";

  return (
    <div className="border-b border-slate-100 pb-3">
      <Input
        type="number"
        label={field.label}
        hint={tol || undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        error={out ? "Вне допуска" : undefined}
        className={out ? "border-red-400" : undefined}
      />
    </div>
  );
}
