"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  AlertTriangle,
  ScrollText,
  Boxes,
  Factory,
  History,
  Images,
  ShieldCheck,
  Link2,
  Upload,
  Printer,
} from "lucide-react";
import {
  apiGet,
  apiPost,
  apiPatch,
  ApiError,
  formatDate,
  formatDateTime,
} from "@/lib/api";
import { useLocale } from "@/lib/i18n/client";
import { useCurrentUser } from "@/components/AppShell";
import {
  Card,
  CardHeader,
  CardBody,
  Button,
  Badge,
  Modal,
  Input,
  Select,
  Spinner,
  EmptyState,
  useToast,
  StatusBadge,
  type SelectOption,
} from "@/components/ui";
import {
  PASSPORT_STATUS_LABEL,
  PASSPORT_STATUS_TONE,
  MEDIA_KIND_LABEL,
  eventLabel,
  type PassportDetail,
  type PassportStatus,
} from "../_types";

const MEDIA_KIND_OPTIONS: SelectOption[] = [
  { value: "INCOMING", label: "Входной контроль" },
  { value: "STAGE", label: "Этап производства" },
  { value: "WELD_MACRO", label: "Макрошлиф шва" },
  { value: "QC", label: "ОТК" },
  { value: "CERT", label: "Сертификат" },
];

const STATUS_OPTIONS: SelectOption[] = [
  { value: "ACTIVE", label: "Активен" },
  { value: "REWORK", label: "Доработка" },
  { value: "SCRAPPED", label: "Утиль" },
];

const QC_VERDICT: Record<string, { label: string; tone: "green" | "red" | "amber" }> = {
  PASSED: { label: "Годен", tone: "green" },
  FAILED: { label: "Брак", tone: "red" },
  PENDING: { label: "В процессе", tone: "amber" },
};

const QC_RESULT_LABEL: Record<string, string> = {
  PASS: "Годен",
  FAIL_REWORK: "Брак — доработка",
  FAIL_SCRAP: "Брак — утиль",
  CONDITIONAL: "Условно годен",
};

export default function PassportDetailPage() {
  const params = useParams<{ uid: string }>();
  const uid = params?.uid ? decodeURIComponent(params.uid) : undefined;
  const { t } = useLocale();
  const toast = useToast();
  const { user } = useCurrentUser();

  const role = user?.role;
  const canEditMedia =
    role === "OPERATOR" || role === "QC" || role === "TECHNOLOGIST" || role === "ADMIN";
  const canLinkMaterial =
    role === "WAREHOUSE" || role === "TECHNOLOGIST" || role === "ADMIN";
  const canSetStatus = role === "QC" || role === "TECHNOLOGIST" || role === "ADMIN";

  const [detail, setDetail] = useState<PassportDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<"none" | "notFound" | "generic">("none");
  const [loaded, setLoaded] = useState(false);

  const [mediaOpen, setMediaOpen] = useState(false);
  const [materialOpen, setMaterialOpen] = useState(false);

  function load() {
    if (!uid) return;
    setLoading(true);
    setError("none");
    apiGet<PassportDetail>(`/passports/${encodeURIComponent(uid)}`)
      .then((d) => {
        setDetail(d);
        setLoading(false);
      })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 404) setError("notFound");
        else if (!(e instanceof ApiError) || e.status !== 401) setError("generic");
        setLoading(false);
      });
  }

  if (!loaded && typeof window !== "undefined" && uid) {
    setLoaded(true);
    load();
  }

  function changeStatus(status: PassportStatus) {
    if (!detail) return;
    apiPatch(`/passports/${detail.id}/status`, { status })
      .then(() => {
        toast.success("Статус паспорта обновлён");
        load();
      })
      .catch((e) => toast.error(e instanceof ApiError ? e.message : "Ошибка"));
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
        title="Паспорт не найден"
        action={
          <Link href="/passports">
            <Button variant="secondary" size="sm">
              <ArrowLeft size={16} />
              К реестру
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
          <Button variant="secondary" size="sm" onClick={load}>
            {t("common.retry")}
          </Button>
        }
      />
    );
  }

  const verdict = QC_VERDICT[detail.qc.verdict] ?? QC_VERDICT.PENDING;

  return (
    <div className="print:bg-white">
      <div className="mb-4 flex items-center justify-between gap-3 print:hidden">
        <Link
          href="/passports"
          className="inline-flex items-center gap-1.5 text-sm text-brand-slate hover:text-brand-navy"
        >
          <ArrowLeft size={16} />
          К реестру паспортов
        </Link>
        <Button variant="ghost" size="sm" onClick={() => window.print()}>
          <Printer size={16} />
          Печать
        </Button>
      </div>

      {/* ---------------- Header: identifiers + QR ---------------- */}
      <Card className="mb-4 overflow-hidden">
        <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex-1">
            <div className="flex items-center gap-2 text-brand-accent">
              <ScrollText size={18} />
              <span className="text-xs font-semibold uppercase tracking-wide">
                Электронный паспорт изделия
              </span>
            </div>
            <h1 className="mt-1 font-mono text-2xl font-bold text-brand-navy">
              {detail.uid}
            </h1>
            <p className="mt-1 text-base font-medium text-brand-navy">
              {detail.orderItem.product.code} · {detail.orderItem.product.name}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Badge tone={PASSPORT_STATUS_TONE[detail.status]}>
                {PASSPORT_STATUS_LABEL[detail.status]}
              </Badge>
              <Badge tone={verdict.tone}>ОТК: {verdict.label}</Badge>
              <StatusBadge
                status={detail.orderItem.order.status}
                label={detail.orderItem.order.status}
                kind="order"
              />
            </div>
            <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <Field label="Заказ">
                <Link
                  href={`/orders/${detail.orderItem.order.id}`}
                  className="font-medium text-brand-navy hover:text-brand-accent"
                >
                  {detail.orderItem.order.number}
                </Link>
              </Field>
              <Field label="Контрагент">
                {detail.orderItem.order.counterparty.name}
              </Field>
              <Field label="Чертёж">{detail.orderItem.drawingNo ?? "—"}</Field>
              <Field label="Дата изготовления">
                {detail.manufacturedAt ? formatDate(detail.manufacturedAt) : "—"}
              </Field>
            </dl>
          </div>

          <div className="flex flex-col items-center gap-2 self-center sm:self-start">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/passports/${detail.id}/qr?format=png`}
              alt={`QR ${detail.uid}`}
              width={160}
              height={160}
              className="h-40 w-40 rounded-lg border border-slate-200 bg-white p-2"
            />
            <span className="font-mono text-[11px] text-brand-slate">{detail.uid}</span>
          </div>
        </div>
      </Card>

      {/* ---------------- Raw material / heat / certificate ---------------- */}
      <Card className="mb-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Boxes size={16} />
              Сырьё и прослеживаемость материала
            </span>
          }
          action={
            canLinkMaterial ? (
              <Button variant="secondary" size="sm" onClick={() => setMaterialOpen(true)}>
                <Link2 size={14} />
                Привязать
              </Button>
            ) : undefined
          }
        />
        <CardBody>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Марка материала">{detail.material.grade ?? "—"}</Field>
            <Field label="№ плавки">{detail.material.heatNo ?? "—"}</Field>
            <Field label="Партия со склада">
              {detail.material.batch ? (
                <Link
                  href={`/stock/${detail.material.batch.stockItem.id}`}
                  className="font-medium text-brand-navy hover:text-brand-accent"
                >
                  {detail.material.batch.batchNo}
                </Link>
              ) : (
                "—"
              )}
            </Field>
            <Field label="Сертификат">
              {detail.material.batch?.certNo ?? "—"}
            </Field>
          </dl>
          {detail.material.batch && (
            <p className="mt-3 text-xs text-brand-slate">
              {detail.material.batch.stockItem.code} ·{" "}
              {detail.material.batch.stockItem.name} · приход{" "}
              {formatDate(detail.material.batch.receivedAt)}
            </p>
          )}
        </CardBody>
      </Card>

      {/* ---------------- Manufacturing parameters ---------------- */}
      <Card className="mb-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Factory size={16} />
              Параметры выпуска
            </span>
          }
        />
        <CardBody>
          <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <Field label="Исполнители">
              {detail.manufacturing.operators.length > 0
                ? detail.manufacturing.operators.join(", ")
                : "—"}
            </Field>
            <Field label="Станки (инв. №)">
              {detail.manufacturing.machines.length > 0
                ? detail.manufacturing.machines
                    .map((m) => `${m.name} (${m.inventoryNo})`)
                    .join(", ")
                : "—"}
            </Field>
          </dl>

          {/* Route backbone */}
          {detail.route.length > 0 && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-brand-slate">
                    <th className="py-2 pr-3">Этап</th>
                    <th className="py-2 pr-3">Цех</th>
                    <th className="py-2 pr-3">Станок</th>
                    <th className="py-2 pr-3">Исполнитель</th>
                    <th className="py-2 pr-3">Завершён</th>
                    <th className="py-2">Статус</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.route.map((s) => (
                    <tr key={s.id} className="border-b border-slate-100 last:border-0">
                      <td className="py-2 pr-3 tabular-nums">{s.seq}</td>
                      <td className="py-2 pr-3">{s.workCenter}</td>
                      <td className="py-2 pr-3">{s.machine?.name ?? "—"}</td>
                      <td className="py-2 pr-3">{s.assignee ?? "—"}</td>
                      <td className="py-2 pr-3">
                        {s.finishedAt ? formatDateTime(s.finishedAt) : "—"}
                      </td>
                      <td className="py-2">
                        <StatusBadge status={s.status} label={s.status} kind="task" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      {/* ---------------- Technological history (timeline) ---------------- */}
      <Card className="mb-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <History size={16} />
              Технологическая история
            </span>
          }
        />
        <CardBody className="p-0">
          {detail.events.length === 0 ? (
            <EmptyState title="Событий пока нет" />
          ) : (
            <ol className="relative ml-5 border-l border-slate-200">
              {detail.events.map((e) => (
                <li key={e.id} className="mb-4 ml-4 last:mb-0">
                  <span className="absolute -left-[7px] mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-brand-accent" />
                  <p className="text-sm font-medium text-brand-navy">
                    {eventLabel(e.eventType)}
                  </p>
                  <p className="text-xs text-brand-slate">
                    {formatDateTime(e.occurredAt)}
                    {e.workCenter ? ` · ${e.workCenter}` : ""}
                    {e.operatorName ? ` · ${e.operatorName}` : ""}
                    {e.machineInvNo ? ` · станок ${e.machineInvNo}` : ""}
                  </p>
                  {e.params != null && (
                    <pre className="mt-1 overflow-x-auto rounded bg-surface-muted px-2 py-1 text-[11px] text-brand-slate">
                      {JSON.stringify(e.params)}
                    </pre>
                  )}
                </li>
              ))}
            </ol>
          )}
        </CardBody>
      </Card>

      {/* ---------------- Media gallery ---------------- */}
      <Card className="mb-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Images size={16} />
              Фото и документы
            </span>
          }
          action={
            canEditMedia ? (
              <Button variant="secondary" size="sm" onClick={() => setMediaOpen(true)}>
                <Upload size={14} />
                Прикрепить
              </Button>
            ) : undefined
          }
        />
        <CardBody>
          {detail.media.length === 0 ? (
            <EmptyState title="Медиа нет" description="Прикрепите фото входного контроля, этапов, швов или сертификат." />
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {detail.media.map((m) => (
                <a
                  key={m.id}
                  href={m.url}
                  target="_blank"
                  rel="noreferrer"
                  className="group block overflow-hidden rounded-lg border border-slate-200 bg-white"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={m.url}
                    alt={m.caption ?? m.kind}
                    className="h-28 w-full object-cover transition group-hover:opacity-90"
                  />
                  <div className="p-2">
                    <Badge tone="blue" className="text-[10px]">
                      {MEDIA_KIND_LABEL[m.kind] ?? m.kind}
                    </Badge>
                    {m.caption && (
                      <p className="mt-1 truncate text-xs text-brand-slate">{m.caption}</p>
                    )}
                  </div>
                </a>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      {/* ---------------- Quality control conclusion ---------------- */}
      <Card className="mb-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <ShieldCheck size={16} />
              Контроль качества
            </span>
          }
          action={<Badge tone={verdict.tone}>{verdict.label}</Badge>}
        />
        <CardBody className="p-0">
          {detail.qc.inspections.length === 0 ? (
            <EmptyState title="Инспекций нет" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {detail.qc.inspections.map((insp) => (
                <li key={insp.id} className="px-5 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-brand-navy">
                      {insp.workCenter} · {insp.checkpoint}
                    </p>
                    <Badge
                      tone={
                        insp.result === "PASS"
                          ? "green"
                          : insp.result === "CONDITIONAL"
                            ? "amber"
                            : insp.result
                              ? "red"
                              : "grey"
                      }
                    >
                      {insp.result
                        ? (QC_RESULT_LABEL[insp.result] ?? insp.result)
                        : "Открыта"}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-brand-slate">
                    Контролёр: {insp.inspector ?? "—"}
                    {insp.passedAt ? ` · ${formatDateTime(insp.passedAt)}` : ""}
                  </p>
                  {insp.defects.length > 0 && (
                    <ul className="mt-1 list-disc pl-5 text-xs text-red-600">
                      {insp.defects.map((d) => (
                        <li key={d.id}>
                          {d.type}: {d.description}
                          {d.severity ? ` (${d.severity})` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {/* ---------------- Status control (QC/TECH/ADMIN) ---------------- */}
      {canSetStatus && (
        <Card className="mb-4 print:hidden">
          <CardHeader title="Управление статусом" />
          <CardBody>
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-48">
                <Select
                  label="Статус паспорта"
                  options={STATUS_OPTIONS}
                  value={detail.status}
                  onChange={(e) => changeStatus(e.target.value as PassportStatus)}
                />
              </div>
              <p className="text-xs text-brand-slate">
                Брак не удаляет паспорт — прослеживаемость сохраняется.
              </p>
            </div>
          </CardBody>
        </Card>
      )}

      {canEditMedia && (
        <AttachMediaModal
          open={mediaOpen}
          passportId={detail.id}
          onClose={() => setMediaOpen(false)}
          onDone={() => {
            setMediaOpen(false);
            toast.success("Медиа прикреплено");
            load();
          }}
        />
      )}
      {canLinkMaterial && (
        <LinkMaterialModal
          open={materialOpen}
          passportId={detail.id}
          initialGrade={detail.material.grade}
          initialHeatNo={detail.material.heatNo}
          initialBatchId={detail.material.stockBatchId}
          onClose={() => setMaterialOpen(false)}
          onDone={() => {
            setMaterialOpen(false);
            toast.success("Материал привязан");
            load();
          }}
        />
      )}
    </div>
  );
}

// ------------------------------- Field ------------------------------------

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-brand-slate">{label}</dt>
      <dd className="mt-0.5 text-brand-navy">{children}</dd>
    </div>
  );
}

// --------------------------- Attach media modal ----------------------------

function AttachMediaModal({
  open,
  passportId,
  onClose,
  onDone,
}: {
  open: boolean;
  passportId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [kind, setKind] = useState("INCOMING");
  const [caption, setCaption] = useState("");
  const [url, setUrl] = useState("");
  const [saving, setSaving] = useState(false);

  function onFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setUrl(typeof reader.result === "string" ? reader.result : "");
    reader.readAsDataURL(file);
  }

  function submit() {
    if (!url.trim()) {
      toast.error("Выберите файл или укажите URL");
      return;
    }
    setSaving(true);
    apiPost(`/passports/${passportId}/media`, {
      kind,
      url,
      caption: caption.trim() || null,
    })
      .then(() => {
        setSaving(false);
        setUrl("");
        setCaption("");
        onDone();
      })
      .catch((e) => {
        setSaving(false);
        toast.error(e instanceof ApiError ? e.message : "Ошибка");
      });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Прикрепить фото / документ"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Отмена
          </Button>
          <Button onClick={submit} loading={saving}>
            Прикрепить
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Select
          label="Тип"
          options={MEDIA_KIND_OPTIONS}
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        />
        <div>
          <label className="mb-1.5 block text-sm font-medium text-brand-navy">
            Файл (фото / PDF)
          </label>
          <input
            type="file"
            accept="image/*,application/pdf"
            onChange={(e) => onFile(e.target.files?.[0])}
            className="block w-full text-sm text-brand-slate file:mr-3 file:rounded-lg file:border-0 file:bg-brand-navy file:px-4 file:py-2 file:text-sm file:font-medium file:text-white"
          />
        </div>
        <Input
          label="Или URL"
          placeholder="https://…"
          value={url.startsWith("data:") ? "" : url}
          onChange={(e) => setUrl(e.target.value)}
          hint={url.startsWith("data:") ? "Файл выбран" : "Внешняя ссылка"}
        />
        <Input
          label="Подпись"
          value={caption}
          onChange={(e) => setCaption(e.target.value)}
          hint="Необязательно"
        />
      </div>
    </Modal>
  );
}

// --------------------------- Link material modal ---------------------------

function LinkMaterialModal({
  open,
  passportId,
  initialGrade,
  initialHeatNo,
  initialBatchId,
  onClose,
  onDone,
}: {
  open: boolean;
  passportId: string;
  initialGrade: string | null;
  initialHeatNo: string | null;
  initialBatchId: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [grade, setGrade] = useState(initialGrade ?? "");
  const [heatNo, setHeatNo] = useState(initialHeatNo ?? "");
  const [batchId, setBatchId] = useState(initialBatchId ?? "");
  const [saving, setSaving] = useState(false);

  function submit() {
    setSaving(true);
    apiPost(`/passports/${passportId}/material`, {
      stockBatchId: batchId.trim() || null,
      materialGrade: grade.trim() || null,
      materialHeatNo: heatNo.trim() || null,
    })
      .then(() => {
        setSaving(false);
        onDone();
      })
      .catch((e) => {
        setSaving(false);
        toast.error(e instanceof ApiError ? e.message : "Ошибка");
      });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Привязка материала / плавки"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Отмена
          </Button>
          <Button onClick={submit} loading={saving}>
            Сохранить
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label="Марка материала"
          value={grade}
          onChange={(e) => setGrade(e.target.value)}
          placeholder="Ст3, 09Г2С…"
        />
        <Input
          label="№ плавки"
          value={heatNo}
          onChange={(e) => setHeatNo(e.target.value)}
        />
        <Input
          label="ID партии со склада"
          value={batchId}
          onChange={(e) => setBatchId(e.target.value)}
          hint="Привязка к сертификату/плавке со склада (необязательно)"
        />
      </div>
    </Modal>
  );
}
