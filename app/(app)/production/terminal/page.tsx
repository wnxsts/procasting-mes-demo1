"use client";

/**
 * MODULE 2 — Shop-floor operator terminal.
 *
 * Built for a tablet on the shop floor: a single big code input (scanner types
 * here, then Enter) resolves a task via POST /api/scan, and renders ONE huge
 * Start or Finish button depending on the task's current status. Start is
 * idempotent on the backend, so a double scan is safe — we just show the
 * resulting state. Everything is oversized and high-contrast for reading at a
 * distance; every action confirms via a toast.
 */

import { useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ScanLine,
  Play,
  CheckCircle2,
  ShieldCheck,
  XCircle,
  RotateCcw,
} from "lucide-react";
import { apiPost, ApiError } from "@/lib/api";
import { useLocale } from "@/lib/i18n/client";
import type { TranslationKey } from "@/lib/i18n";
import { useCurrentUser } from "@/components/AppShell";
import { Button, StatusBadge, Spinner, useToast } from "@/components/ui";
import {
  type TaskStatus,
  canOperate,
  workCenterKindLabel,
} from "../_shared";

// Minimal task shape returned inside a scan result (resolveScan include).
interface ScannedTask {
  id: string;
  seq: number;
  status: TaskStatus;
  assignee: { id: string; fullName: string } | null;
  orderItem: {
    id: string;
    qty: number;
    product: { id: string; code: string; name: string };
    order: { id: string; number: string };
  } | null;
  workCenter: { id: string; kind: string; name: string } | null;
  machine: { id: string; name: string; inventoryNo: string } | null;
}

interface ScanResult {
  type: "PASSPORT" | "ORDER" | "TASK" | "UNKNOWN";
  task?: ScannedTask;
}

export default function TerminalPage() {
  const { t } = useLocale();
  const { user } = useCurrentUser();
  const toast = useToast();

  const inputRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  const [scanning, setScanning] = useState(false);
  const [acting, setActing] = useState(false);
  const [task, setTask] = useState<ScannedTask | null>(null);
  // "not a task" feedback (passport/order/unknown) without blowing away the UI.
  const [notTask, setNotTask] = useState<string | null>(null);

  function reset() {
    setTask(null);
    setNotTask(null);
    setCode("");
    inputRef.current?.focus();
  }

  function scan() {
    const value = code.trim();
    if (!value || scanning) return;
    setScanning(true);
    setNotTask(null);
    apiPost<ScanResult>("/scan", { code: value })
      .then((res) => {
        setScanning(false);
        if (res.type === "TASK" && res.task) {
          setTask(res.task);
          setCode("");
        } else {
          setTask(null);
          setNotTask(
            res.type === "ORDER"
              ? "Это код заказа, а не задания. Отсканируйте код задания."
              : res.type === "PASSPORT"
                ? "Это паспорт изделия, а не задание."
                : "Код не распознан.",
          );
        }
      })
      .catch((e: unknown) => {
        setScanning(false);
        setTask(null);
        const msg =
          e instanceof ApiError
            ? e.code === "SCAN_NOT_FOUND"
              ? "Код не найден в системе."
              : e.message
            : "Ошибка сканирования.";
        setNotTask(msg);
        toast.error(msg);
      });
  }

  function act(kind: "start" | "finish") {
    if (!task) return;
    setActing(true);
    apiPost<ScannedTask>(`/tasks/${task.id}/${kind}`, kind === "start" ? { source: "scan" } : {})
      .then((updated) => {
        setActing(false);
        setTask((prev) => (prev ? { ...prev, status: updated.status } : prev));
        if (kind === "start") {
          toast.success("Задание запущено");
        } else if (updated.status === "QC_HOLD") {
          toast.success("Завершено · передано в ОТК");
        } else {
          toast.success("Задание завершено");
        }
      })
      .catch((e: unknown) => {
        setActing(false);
        const msg =
          e instanceof ApiError
            ? e.code === "FORBIDDEN"
              ? "Это задание назначено другому оператору."
              : e.message
            : "Не удалось выполнить действие.";
        toast.error(msg);
      });
  }

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4">
        <Link
          href="/production"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-slate hover:text-brand-navy"
        >
          <ArrowLeft size={16} />
          К доске заданий
        </Link>
      </div>

      <h1 className="mb-1 text-2xl font-semibold text-brand-navy">
        Терминал оператора
      </h1>
      <p className="mb-6 text-sm text-brand-slate">
        Отсканируйте или введите код задания и нажмите «Найти».
      </p>

      {/* Scan input — large target, scanner types here then submits on Enter */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          scan();
        }}
        className="mb-6 flex flex-col gap-3 sm:flex-row"
      >
        <div className="relative flex-1">
          <ScanLine
            size={24}
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-brand-slate"
          />
          <input
            ref={inputRef}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            inputMode="text"
            autoFocus
            placeholder="Код задания…"
            aria-label="Код задания"
            className="min-h-[64px] w-full rounded-xl border border-slate-200 bg-white pl-12 pr-4 text-xl font-medium text-brand-navy placeholder:text-slate-400 focus:border-brand-accent focus:outline-none focus:ring-2 focus:ring-brand-accent/40"
          />
        </div>
        <Button
          type="submit"
          variant="primary"
          loading={scanning}
          className="min-h-[64px] px-8 text-lg"
        >
          Найти
        </Button>
      </form>

      {/* Not-a-task feedback */}
      {notTask && !task && (
        <div className="flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-5 py-4 text-red-700">
          <XCircle size={24} className="shrink-0" />
          <span className="text-base font-medium">{notTask}</span>
        </div>
      )}

      {/* Task card */}
      {task && (
        <TaskCard
          task={task}
          acting={acting}
          canAct={canOperate(user?.role, user?.id, task.assignee?.id)}
          onStart={() => act("start")}
          onFinish={() => act("finish")}
          onReset={reset}
          t={t}
        />
      )}
    </div>
  );
}

// -------------------------------- task card --------------------------------

function TaskCard({
  task,
  acting,
  canAct,
  onStart,
  onFinish,
  onReset,
  t,
}: {
  task: ScannedTask;
  acting: boolean;
  canAct: boolean;
  onStart: () => void;
  onFinish: () => void;
  onReset: () => void;
  t: (key: TranslationKey) => string;
}) {
  const isStartable = task.status === "RESERVED";
  const isFinishable = task.status === "IN_PROGRESS";
  const isDone =
    task.status === "QC_HOLD" ||
    task.status === "QC_PASSED" ||
    task.status === "DONE";

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      {/* Heading */}
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-brand-slate">Задание</p>
          <h2 className="text-3xl font-bold text-brand-navy">#{task.seq}</h2>
          <p className="mt-1 text-lg text-brand-navy">
            {task.orderItem?.order.number ?? "—"}
          </p>
          <p className="text-base text-brand-slate">
            {task.orderItem?.product.code ?? ""}{" "}
            {task.orderItem?.product.name ?? ""}
          </p>
        </div>
        <StatusBadge
          status={task.status}
          kind="task"
          label={t(`task.status.${task.status}` as TranslationKey)}
          className="text-sm"
        />
      </div>

      {/* Context grid */}
      <div className="mb-6 grid grid-cols-2 gap-3 text-base">
        <Info label="Участок" value={
          task.workCenter
            ? `${task.workCenter.name} (${workCenterKindLabel(task.workCenter.kind)})`
            : "—"
        } />
        <Info
          label="Станок"
          value={task.machine ? task.machine.name : "—"}
        />
        <Info label="Исполнитель" value={task.assignee?.fullName ?? "—"} />
        <Info
          label="Кол-во"
          value={task.orderItem ? `${task.orderItem.qty} шт` : "—"}
        />
      </div>

      {/* The one big action */}
      {isStartable ? (
        canAct ? (
          <button
            type="button"
            onClick={onStart}
            disabled={acting}
            className="flex min-h-[88px] w-full items-center justify-center gap-3 rounded-2xl bg-brand-navy text-2xl font-bold text-white transition-colors hover:bg-brand-navy/90 disabled:opacity-60"
          >
            {acting ? <Spinner size={28} className="border-white/40 border-t-white" /> : <Play size={32} />}
            СТАРТ
          </button>
        ) : (
          <ForbiddenNote />
        )
      ) : isFinishable ? (
        canAct ? (
          <button
            type="button"
            onClick={onFinish}
            disabled={acting}
            className="flex min-h-[88px] w-full items-center justify-center gap-3 rounded-2xl bg-green-600 text-2xl font-bold text-white transition-colors hover:bg-green-700 disabled:opacity-60"
          >
            {acting ? <Spinner size={28} className="border-white/40 border-t-white" /> : <CheckCircle2 size={32} />}
            ФИНИШ
          </button>
        ) : (
          <ForbiddenNote />
        )
      ) : isDone ? (
        <div className="flex min-h-[88px] w-full items-center justify-center gap-3 rounded-2xl border-2 border-orange-200 bg-orange-50 text-xl font-bold text-orange-800">
          <ShieldCheck size={28} />
          {task.status === "QC_HOLD"
            ? "Передано в ОТК"
            : task.status === "DONE"
              ? "Задание выполнено"
              : "Контроль пройден"}
        </div>
      ) : (
        <div className="flex min-h-[72px] w-full items-center justify-center rounded-2xl border border-slate-200 bg-surface-muted text-lg font-medium text-brand-slate">
          Действие недоступно в статусе «
          {t(`task.status.${task.status}` as TranslationKey)}»
        </div>
      )}

      {/* Next-scan reset */}
      <button
        type="button"
        onClick={onReset}
        className="mt-4 flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl border border-slate-200 text-base font-medium text-brand-slate hover:bg-surface-muted"
      >
        <RotateCcw size={18} />
        Следующее задание
      </button>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-surface-muted px-4 py-3">
      <p className="text-xs uppercase tracking-wide text-brand-slate">{label}</p>
      <p className="mt-0.5 font-semibold text-brand-navy">{value}</p>
    </div>
  );
}

function ForbiddenNote() {
  return (
    <div className="flex min-h-[72px] w-full items-center justify-center gap-3 rounded-2xl border-2 border-amber-200 bg-amber-50 text-lg font-semibold text-amber-800">
      <XCircle size={24} />
      Задание назначено другому оператору
    </div>
  );
}
