"use client";

/**
 * MODULE 2 — Production task detail.
 *
 * Shows order/product/drawing, work center, machine, assignee, norm, status,
 * timing (start/finish/fact/deviation) and the QC inspection history. Big
 * Start / Finish buttons (>=56px) gated by status + role. After a finish that
 * lands in QC_HOLD we surface a "handed to QC" banner.
 */

import { use, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Play,
  CheckCircle2,
  ShieldCheck,
  Clock,
} from "lucide-react";
import { apiGet, apiPost, formatDateTime, ApiError } from "@/lib/api";
import { useLocale } from "@/lib/i18n/client";
import type { TranslationKey } from "@/lib/i18n";
import { useCurrentUser } from "@/components/AppShell";
import {
  Card,
  CardHeader,
  CardBody,
  Button,
  StatusBadge,
  Badge,
  EmptyState,
  Spinner,
  useToast,
} from "@/components/ui";
import {
  type TaskDetail,
  type InspectionRow,
  canOperate,
  deviationView,
  DEVIATION_TONE_CLASS,
  normFactLabel,
  workCenterKindLabel,
} from "../_shared";

// QC result → Russian label + badge tone (no i18n key for tone).
const QC_RESULT_LABEL: Record<string, string> = {
  PASS: "Годен",
  FAIL_REWORK: "Брак — доработка",
  FAIL_SCRAP: "Брак — утиль",
  CONDITIONAL: "Условно годен",
};

export default function TaskDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { t } = useLocale();
  const { user } = useCurrentUser();
  const toast = useToast();

  const [task, setTask] = useState<TaskDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [acting, setActing] = useState(false);
  // Banner shown right after a finish that handed the task to QC.
  const [handedToQc, setHandedToQc] = useState(false);

  function load() {
    setLoading(true);
    setError(false);
    apiGet<TaskDetail>(`/tasks/${id}`)
      .then((data) => {
        setTask(data);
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

  function act(kind: "start" | "finish") {
    setActing(true);
    setHandedToQc(false);
    apiPost<TaskDetail>(`/tasks/${id}/${kind}`, kind === "start" ? { source: "terminal" } : {})
      .then((updated) => {
        setActing(false);
        if (kind === "start") {
          toast.success("Задание запущено");
        } else if (updated.status === "QC_HOLD") {
          setHandedToQc(true);
          toast.success("Задание завершено и передано в ОТК");
        } else {
          toast.success("Задание завершено");
        }
        load();
      })
      .catch((e: unknown) => {
        setActing(false);
        const msg =
          e instanceof ApiError
            ? e.code === "FORBIDDEN"
              ? "Можно работать только с назначенным вам заданием"
              : e.message
            : "Не удалось выполнить действие";
        toast.error(msg);
      });
  }

  const canAct = canOperate(user?.role, user?.id, task?.assignee?.id);
  const showStart = !!task && task.status === "RESERVED" && canAct;
  const showFinish = !!task && task.status === "IN_PROGRESS" && canAct;

  return (
    <div>
      <div className="mb-4">
        <Link
          href="/production"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-slate hover:text-brand-navy"
        >
          <ArrowLeft size={16} />
          К доске заданий
        </Link>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-24">
          <Spinner size={28} />
        </div>
      ) : error || !task ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={AlertTriangle}
              title={error ? t("common.error") : "Задание не найдено"}
              action={
                <Button variant="secondary" size="sm" onClick={load}>
                  {t("common.retry")}
                </Button>
              }
            />
          </CardBody>
        </Card>
      ) : (
        <>
          {/* Header */}
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 className="text-xl font-semibold text-brand-navy sm:text-2xl">
                Задание #{task.seq}
              </h1>
              <p className="mt-1 text-sm text-brand-slate">
                {task.orderItem?.order.number ?? "—"} ·{" "}
                {task.orderItem?.product.code ?? ""}{" "}
                {task.orderItem?.product.name ?? ""}
              </p>
            </div>
            <StatusBadge
              status={task.status}
              kind="task"
              label={t(`task.status.${task.status}` as TranslationKey)}
              className="self-start text-sm"
            />
          </div>

          {/* Handed-to-QC banner */}
          {(handedToQc || task.status === "QC_HOLD") && (
            <div className="mb-5 flex items-center gap-3 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-orange-800">
              <ShieldCheck size={20} className="shrink-0" />
              <span className="text-sm font-medium">
                Задание передано в ОТК и ожидает контроля качества.
              </span>
            </div>
          )}

          {/* Big action buttons — operator-first, >=56px targets */}
          {(showStart || showFinish) && (
            <div className="mb-6 grid grid-cols-1 gap-3 sm:max-w-md">
              {showStart && (
                <Button
                  variant="primary"
                  onClick={() => act("start")}
                  loading={acting}
                  className="min-h-[56px] text-lg"
                >
                  <Play size={22} />
                  Старт
                </Button>
              )}
              {showFinish && (
                <Button
                  variant="primary"
                  onClick={() => act("finish")}
                  loading={acting}
                  className="min-h-[56px] bg-green-600 text-lg hover:bg-green-700"
                >
                  <CheckCircle2 size={22} />
                  Финиш
                </Button>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Details */}
            <Card>
              <CardHeader title="Параметры задания" />
              <CardBody className="space-y-0 divide-y divide-slate-100">
                <Row label="Заказ" value={task.orderItem?.order.number ?? "—"} />
                <Row
                  label="Изделие"
                  value={
                    task.orderItem
                      ? `${task.orderItem.product.code} · ${task.orderItem.product.name}`
                      : "—"
                  }
                />
                <Row
                  label="Кол-во"
                  value={
                    task.orderItem
                      ? `${task.orderItem.qty} ${task.orderItem.product.unit ?? "шт"}`
                      : "—"
                  }
                />
                <Row
                  label="Участок"
                  value={
                    task.workCenter
                      ? `${task.workCenter.name} (${workCenterKindLabel(task.workCenter.kind)})`
                      : "—"
                  }
                />
                <Row
                  label="Станок"
                  value={
                    task.machine
                      ? `${task.machine.name} · ${task.machine.inventoryNo}`
                      : "—"
                  }
                />
                <Row label="Исполнитель" value={task.assignee?.fullName ?? "—"} />
                <Row label="Бригада" value={task.brigade ?? "—"} />
                <Row
                  label="Контроль ОТК"
                  value={
                    task.requiresQc ? (
                      <Badge tone="orange">Требуется</Badge>
                    ) : (
                      <Badge tone="grey">Не требуется</Badge>
                    )
                  }
                />
              </CardBody>
            </Card>

            {/* Timing */}
            <Card>
              <CardHeader
                title={
                  <span className="flex items-center gap-2">
                    <Clock size={16} /> Тайминг
                  </span>
                }
              />
              <CardBody className="space-y-0 divide-y divide-slate-100">
                <Row label="Норма" value={task.noNorm ? "нет нормы" : `${task.normMinutes} мин`} />
                <Row label="Старт" value={formatDateTime(task.startedAt)} />
                <Row label="Финиш" value={formatDateTime(task.finishedAt)} />
                <Row
                  label="Норма / факт"
                  value={normFactLabel(task)}
                />
                <Row
                  label="Отклонение"
                  value={
                    <span
                      className={`font-medium ${DEVIATION_TONE_CLASS[deviationView(task).tone]}`}
                    >
                      {deviationView(task).label}
                    </span>
                  }
                />
              </CardBody>
            </Card>
          </div>

          {/* QC inspections */}
          <Card className="mt-5">
            <CardHeader title="История инспекций ОТК" />
            <CardBody className="p-0">
              {!task.inspections || task.inspections.length === 0 ? (
                <EmptyState
                  icon={ShieldCheck}
                  title="Инспекций ОТК ещё не было"
                />
              ) : (
                <ul className="divide-y divide-slate-100">
                  {task.inspections.map((insp) => (
                    <InspectionItem key={insp.id} insp={insp} />
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </>
      )}
    </div>
  );
}

// --------------------------------- pieces ----------------------------------

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span className="text-sm text-brand-slate">{label}</span>
      <span className="text-right text-sm font-medium text-brand-navy">{value}</span>
    </div>
  );
}

function InspectionItem({ insp }: { insp: InspectionRow }) {
  const resultLabel = insp.result ? QC_RESULT_LABEL[insp.result] ?? insp.result : null;
  const tone =
    insp.result === "PASS"
      ? "green"
      : insp.result === "CONDITIONAL"
        ? "amber"
        : insp.result
          ? "red"
          : "grey";
  return (
    <li className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="leading-tight">
        <span className="text-sm font-medium text-brand-navy">
          {insp.checkpoint?.name ?? "Контрольная точка"}
        </span>
        <span className="block text-xs text-brand-slate">
          {insp.inspector?.fullName ?? "—"} · {formatDateTime(insp.createdAt)}
        </span>
        {insp.overrideReason && (
          <span className="block text-xs text-amber-700">
            Переопределено: {insp.overrideReason}
          </span>
        )}
      </div>
      <Badge tone={tone}>
        {resultLabel ?? "Ожидает результата"}
      </Badge>
    </li>
  );
}
