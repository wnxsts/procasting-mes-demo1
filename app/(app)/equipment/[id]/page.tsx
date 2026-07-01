"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  AlertTriangle,
  Gauge,
  Play,
  Pause,
  Wrench,
  AlertOctagon,
  CalendarPlus,
  CheckCircle2,
  Clock,
} from "lucide-react";
import {
  apiGet,
  apiList,
  apiPost,
  ApiError,
  formatNumber,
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
  type SelectOption,
} from "@/components/ui";
import {
  MACHINE_KIND_LABEL,
  MACHINE_STATUS_LABEL,
  MACHINE_STATUS_TONE,
  DOWNTIME_REASON_LABEL,
  DOWNTIME_REASON_TONE,
  formatDuration,
  type MachineDetail,
  type MachineStatusCode,
  type DowntimeReasonCode,
  type DowntimeRow,
  type MaintenanceRow,
  type OeeResult,
} from "../_types";

const REASON_OPTIONS: SelectOption[] = [
  { value: "PLANNED", label: "Плановый" },
  { value: "SETUP", label: "Переналадка" },
  { value: "BREAKDOWN", label: "Поломка" },
  { value: "NO_MATERIAL", label: "Нет материала" },
  { value: "NO_OPERATOR", label: "Нет оператора" },
  { value: "OTHER", label: "Прочее" },
];

const PERIOD_OPTIONS: SelectOption[] = [
  { value: "7", label: "7 дней" },
  { value: "30", label: "30 дней" },
  { value: "90", label: "90 дней" },
];

export default function MachineDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const { t } = useLocale();
  const toast = useToast();
  const { user } = useCurrentUser();

  const canManage = user?.role === "TECHNOLOGIST" || user?.role === "ADMIN";
  const canSetStatus = canManage || user?.role === "OPERATOR";

  const [machine, setMachine] = useState<MachineDetail | null>(null);
  const [downtimes, setDowntimes] = useState<DowntimeRow[]>([]);
  const [plans, setPlans] = useState<MaintenanceRow[]>([]);
  const [oee, setOee] = useState<OeeResult | null>(null);
  const [periodDays, setPeriodDays] = useState("30");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<"none" | "notFound" | "generic">("none");
  const [loaded, setLoaded] = useState(false);

  // Status modal state
  const [statusModal, setStatusModal] = useState<MachineStatusCode | null>(null);
  const [reason, setReason] = useState<DowntimeReasonCode>("OTHER");
  const [statusNote, setStatusNote] = useState("");
  const [acting, setActing] = useState(false);

  // Maintenance modal state
  const [planOpen, setPlanOpen] = useState(false);

  function loadMachine() {
    if (!id) return;
    apiGet<MachineDetail>(`/machines/${id}`)
      .then((data) => {
        setMachine(data);
        setLoading(false);
      })
      .catch((e) => {
        setLoading(false);
        if (e instanceof ApiError && e.status === 404) setError("notFound");
        else setError("generic");
      });
  }

  function loadDowntimes() {
    if (!id) return;
    apiList<DowntimeRow>(`/machines/${id}/downtime`)
      .then((res) => setDowntimes(res.items))
      .catch(() => setDowntimes([]));
  }

  function loadPlans() {
    if (!id) return;
    apiList<MaintenanceRow>(`/machines/${id}/maintenance`)
      .then((res) => setPlans(res.items))
      .catch(() => setPlans([]));
  }

  function loadOee(days = periodDays) {
    if (!id) return;
    const to = new Date();
    const from = new Date(to.getTime() - Number(days) * 24 * 60 * 60 * 1000);
    const params = new URLSearchParams();
    params.set("from", from.toISOString());
    params.set("to", to.toISOString());
    apiGet<OeeResult>(`/machines/${id}/oee?${params.toString()}`)
      .then((data) => setOee(data))
      .catch(() => setOee(null));
  }

  function refresh() {
    loadMachine();
    loadDowntimes();
    loadPlans();
    loadOee();
  }

  if (!loaded && typeof window !== "undefined" && id) {
    setLoaded(true);
    refresh();
  }

  function changePeriod(days: string) {
    setPeriodDays(days);
    loadOee(days);
  }

  function openStatus(target: MachineStatusCode) {
    setStatusModal(target);
    setReason(target === "MAINTENANCE" ? "PLANNED" : target === "BREAKDOWN" ? "BREAKDOWN" : "OTHER");
    setStatusNote("");
  }

  function submitStatus() {
    if (!id || !statusModal) return;
    setActing(true);
    const body: Record<string, unknown> = { status: statusModal };
    if (statusModal !== "RUNNING") {
      body.reason = reason;
      body.note = statusNote.trim() || null;
    }
    apiPost(`/machines/${id}/status`, body)
      .then(() => {
        setActing(false);
        setStatusModal(null);
        toast.success("Статус обновлён");
        refresh();
      })
      .catch((e) => {
        setActing(false);
        toast.error(e instanceof ApiError ? e.message : "Ошибка смены статуса");
      });
  }

  function completePlan(planId: string) {
    if (!id) return;
    apiPost(`/machines/${id}/maintenance`, { action: "complete", planId })
      .then(() => {
        toast.success("ТО отмечено выполненным");
        refresh();
      })
      .catch((e) => {
        toast.error(e instanceof ApiError ? e.message : "Ошибка");
      });
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24">
        <Spinner size={28} />
      </div>
    );
  }

  if (error === "notFound" || !machine) {
    return (
      <EmptyState
        icon={AlertTriangle}
        title="Станок не найден"
        action={
          <Link href="/equipment">
            <Button variant="secondary" size="sm">
              <ArrowLeft size={16} />К парку станков
            </Button>
          </Link>
        }
      />
    );
  }

  if (error === "generic") {
    return (
      <EmptyState
        icon={AlertTriangle}
        title={t("common.error")}
        action={
          <Button variant="secondary" size="sm" onClick={refresh}>
            {t("common.retry")}
          </Button>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link
          href="/equipment"
          className="inline-flex items-center gap-1 text-sm text-brand-slate hover:text-brand-accent"
        >
          <ArrowLeft size={16} />
          {t("nav.equipment")}
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-xl font-semibold text-brand-navy sm:text-2xl">
            {machine.name}
          </h1>
          <Badge tone={MACHINE_STATUS_TONE[machine.status]}>
            {MACHINE_STATUS_LABEL[machine.status]}
          </Badge>
          {machine.openDowntimeReason && (
            <Badge tone={DOWNTIME_REASON_TONE[machine.openDowntimeReason]}>
              {DOWNTIME_REASON_LABEL[machine.openDowntimeReason]}
              {machine.openDowntimeSince
                ? ` · с ${formatDateTime(machine.openDowntimeSince)}`
                : ""}
            </Badge>
          )}
        </div>
      </div>

      {/* Static data */}
      <Card>
        <CardHeader title="Карточка станка" />
        <CardBody className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Инвентарный №" value={machine.inventoryNo} />
          <Field label="Серийный №" value={machine.serialNo ?? "—"} />
          <Field label="Тип" value={MACHINE_KIND_LABEL[machine.kind]} />
          <Field label="Участок" value={machine.workCenterName} />
          <Field label="Моточасы" value={formatNumber(machine.runningHours)} />
          <Field
            label="Интервал ТО, моточасов"
            value={
              machine.maintenanceIntervalHours != null
                ? formatNumber(machine.maintenanceIntervalHours)
                : "—"
            }
          />
          <Field
            label="Последнее ТО"
            value={
              machine.lastMaintenanceAt ? formatDate(machine.lastMaintenanceAt) : "—"
            }
          />
        </CardBody>
      </Card>

      {/* Status switcher */}
      {canSetStatus && (
        <Card>
          <CardHeader title="Динамический статус" />
          <CardBody className="flex flex-wrap gap-2">
            <Button
              variant={machine.status === "RUNNING" ? "primary" : "secondary"}
              onClick={() => openStatus("RUNNING")}
            >
              <Play size={18} />В работу
            </Button>
            <Button
              variant={machine.status === "IDLE" ? "primary" : "secondary"}
              onClick={() => openStatus("IDLE")}
            >
              <Pause size={18} />
              Простой
            </Button>
            <Button
              variant={machine.status === "MAINTENANCE" ? "primary" : "secondary"}
              onClick={() => openStatus("MAINTENANCE")}
            >
              <Wrench size={18} />
              ТО / ремонт
            </Button>
            <Button
              variant={machine.status === "BREAKDOWN" ? "danger" : "secondary"}
              onClick={() => openStatus("BREAKDOWN")}
            >
              <AlertOctagon size={18} />
              Поломка
            </Button>
          </CardBody>
        </Card>
      )}

      {/* OEE */}
      <Card>
        <CardHeader
          title="OEE — общая эффективность"
          action={
            <div className="w-36">
              <Select
                options={PERIOD_OPTIONS}
                value={periodDays}
                onChange={(e) => changePeriod(e.target.value)}
                aria-label="Период"
              />
            </div>
          }
        />
        <CardBody>
          {oee ? (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <OeeBar label="Доступность" pct={oee.availabilityPct} tone="blue" />
                <OeeBar
                  label="Производительность"
                  pct={oee.performancePct}
                  tone="amber"
                />
                <OeeBar label="Качество" pct={oee.qualityPct} tone="green" />
                <OeeBar label="OEE" pct={oee.oeePct} tone="accent" emphasize />
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <Metric
                  label="Фонд времени"
                  value={formatDuration(oee.fundMinutes)}
                />
                <Metric
                  label="Простои"
                  value={formatDuration(oee.downtimeMinutes)}
                />
                <Metric label="Операций выполнено" value={String(oee.operationsDone)} />
                <Metric
                  label="Годных / всего"
                  value={
                    oee.totalCount > 0
                      ? `${oee.goodCount} / ${oee.totalCount}`
                      : "нет данных"
                  }
                />
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center py-8">
              <Spinner size={22} />
            </div>
          )}
        </CardBody>
      </Card>

      {/* Downtime feed */}
      <Card>
        <CardHeader title="Лента простоев" />
        <CardBody className="p-0">
          {downtimes.length === 0 ? (
            <EmptyState icon={Clock} title="Простоев нет" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {downtimes.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm"
                >
                  <div className="flex items-center gap-2">
                    <Badge tone={DOWNTIME_REASON_TONE[d.reason]}>
                      {DOWNTIME_REASON_LABEL[d.reason]}
                    </Badge>
                    <span className="text-brand-navy">
                      {formatDateTime(d.startedAt)}
                      {d.endedAt ? ` — ${formatDateTime(d.endedAt)}` : " — открыт"}
                    </span>
                    {d.note && <span className="text-brand-slate">· {d.note}</span>}
                  </div>
                  <span
                    className={
                      d.endedAt
                        ? "tabular-nums text-brand-slate"
                        : "tabular-nums font-medium text-amber-600"
                    }
                  >
                    {formatDuration(d.durationMinutes)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {/* Maintenance plans */}
      <Card>
        <CardHeader
          title="Планово-предупредительный ремонт (ППР)"
          action={
            canManage ? (
              <Button size="sm" onClick={() => setPlanOpen(true)}>
                <CalendarPlus size={16} />
                Запланировать ТО
              </Button>
            ) : undefined
          }
        />
        <CardBody className="p-0">
          {plans.length === 0 ? (
            <EmptyState icon={Gauge} title="Планов ТО нет" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {plans.map((p) => {
                const overdue = !p.doneAt && new Date(p.scheduledAt).getTime() < Date.now();
                return (
                  <li
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm"
                  >
                    <div className="flex items-center gap-2">
                      {p.doneAt ? (
                        <Badge tone="green">Выполнено</Badge>
                      ) : overdue ? (
                        <Badge tone="red">Просрочено</Badge>
                      ) : (
                        <Badge tone="blue">Запланировано</Badge>
                      )}
                      <span className="text-brand-navy">
                        {formatDate(p.scheduledAt)}
                        {p.doneAt ? ` · выполнено ${formatDate(p.doneAt)}` : ""}
                      </span>
                      {p.note && <span className="text-brand-slate">· {p.note}</span>}
                    </div>
                    {canManage && !p.doneAt && (
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => completePlan(p.id)}
                      >
                        <CheckCircle2 size={16} />
                        Выполнено
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>

      {/* Status modal */}
      <Modal
        open={statusModal !== null}
        onClose={() => setStatusModal(null)}
        title={
          statusModal ? `Статус: ${MACHINE_STATUS_LABEL[statusModal]}` : "Статус"
        }
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setStatusModal(null)}
              disabled={acting}
            >
              Отмена
            </Button>
            <Button onClick={submitStatus} loading={acting}>
              Применить
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          {statusModal === "RUNNING" ? (
            <p className="text-sm text-brand-slate">
              Станок переводится в работу. Открытый простой будет закрыт.
            </p>
          ) : (
            <>
              <Select
                label="Причина простоя"
                options={REASON_OPTIONS}
                value={reason}
                onChange={(e) => setReason(e.target.value as DowntimeReasonCode)}
              />
              <Input
                label="Примечание"
                value={statusNote}
                onChange={(e) => setStatusNote(e.target.value)}
                hint="Необязательно"
              />
            </>
          )}
        </div>
      </Modal>

      {/* Schedule maintenance modal */}
      {canManage && id && (
        <SchedulePlanModal
          machineId={id}
          open={planOpen}
          onClose={() => setPlanOpen(false)}
          onDone={() => {
            setPlanOpen(false);
            toast.success("ТО запланировано");
            loadPlans();
          }}
        />
      )}
    </div>
  );
}

// ------------------------------- subcomponents -------------------------------

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs font-medium text-brand-slate">{label}</p>
      <p className="mt-0.5 text-sm font-medium text-brand-navy">{value}</p>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-surface-muted px-3 py-2">
      <p className="text-xs text-brand-slate">{label}</p>
      <p className="mt-0.5 font-semibold tabular-nums text-brand-navy">{value}</p>
    </div>
  );
}

const BAR_TONE: Record<string, string> = {
  blue: "bg-blue-500",
  amber: "bg-amber-500",
  green: "bg-green-500",
  accent: "bg-brand-accent",
};

function OeeBar({
  label,
  pct,
  tone,
  emphasize = false,
}: {
  label: string;
  pct: number;
  tone: "blue" | "amber" | "green" | "accent";
  emphasize?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div
      className={
        emphasize
          ? "rounded-lg border border-brand-accent/30 bg-brand-accent/5 p-3"
          : "rounded-lg border border-slate-200 p-3"
      }
    >
      <div className="flex items-baseline justify-between">
        <span className="text-xs font-medium text-brand-slate">{label}</span>
        <span className="text-lg font-semibold tabular-nums text-brand-navy">
          {pct}%
        </span>
      </div>
      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full ${BAR_TONE[tone]}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

// ------------------------------- Schedule modal -------------------------------

function todayIso(): string {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

function SchedulePlanModal({
  machineId,
  open,
  onClose,
  onDone,
}: {
  machineId: string;
  open: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [scheduledAt, setScheduledAt] = useState(todayIso());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  function submit() {
    if (!scheduledAt) {
      toast.error("Укажите дату ТО");
      return;
    }
    setSaving(true);
    apiPost(`/machines/${machineId}/maintenance`, {
      action: "schedule",
      scheduledAt: new Date(scheduledAt).toISOString(),
      note: note.trim() || null,
    })
      .then(() => {
        setSaving(false);
        setNote("");
        setScheduledAt(todayIso());
        onDone();
      })
      .catch((e) => {
        setSaving(false);
        toast.error(e instanceof ApiError ? e.message : "Ошибка планирования");
      });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Запланировать ТО"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Отмена
          </Button>
          <Button onClick={submit} loading={saving}>
            <CalendarPlus size={18} />
            Запланировать
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input
          label="Дата ТО"
          type="date"
          value={scheduledAt}
          onChange={(e) => setScheduledAt(e.target.value)}
        />
        <Input
          label="Примечание"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          hint="Необязательно"
        />
      </div>
    </Modal>
  );
}
