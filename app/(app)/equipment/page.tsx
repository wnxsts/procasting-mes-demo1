"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus, AlertTriangle, Wrench, Gauge } from "lucide-react";
import { apiList, apiPost, ApiError, formatNumber, formatDate } from "@/lib/api";
import { useLocale } from "@/lib/i18n/client";
import { useCurrentUser } from "@/components/AppShell";
import {
  Card,
  CardBody,
  PageHeader,
  Table,
  Badge,
  Input,
  Button,
  Modal,
  Select,
  EmptyState,
  useToast,
  type Column,
  type SelectOption,
} from "@/components/ui";
import {
  MACHINE_KIND_LABEL,
  MACHINE_STATUS_LABEL,
  MACHINE_STATUS_TONE,
  DOWNTIME_REASON_LABEL,
  type MachineListRow,
  type MachineStatusCode,
  type WorkCenterOption,
} from "./_types";

const STATUS_FILTER_OPTIONS: SelectOption[] = [
  { value: "", label: "Все статусы" },
  { value: "RUNNING", label: "В работе" },
  { value: "IDLE", label: "Простой" },
  { value: "MAINTENANCE", label: "ТО / ремонт" },
  { value: "BREAKDOWN", label: "Поломка" },
];

const KIND_OPTIONS: SelectOption[] = [
  { value: "CNC", label: "ЧПУ" },
  { value: "LATHE", label: "Токарный" },
  { value: "MILLING", label: "Фрезерный" },
  { value: "LASER", label: "Лазер" },
  { value: "OTHER", label: "Прочее" },
];

export default function EquipmentListPage() {
  const { t } = useLocale();
  const toast = useToast();
  const { user } = useCurrentUser();
  const canManage = user?.role === "TECHNOLOGIST" || user?.role === "ADMIN";

  const [rows, setRows] = useState<MachineListRow[]>([]);
  const [workCenters, setWorkCenters] = useState<WorkCenterOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const [statusFilter, setStatusFilter] = useState("");
  const [wcFilter, setWcFilter] = useState("");
  const [createOpen, setCreateOpen] = useState(false);

  function load(status = statusFilter, wc = wcFilter) {
    setLoading(true);
    setError(false);
    const params = new URLSearchParams();
    params.set("view", "cards");
    if (status) params.set("status", status);
    if (wc) params.set("workCenterId", wc);
    apiList<MachineListRow>(`/machines?${params.toString()}`)
      .then((res) => {
        setRows(res.items);
        setLoading(false);
      })
      .catch((e) => {
        setError(!(e instanceof ApiError) || e.status !== 401);
        setLoading(false);
      });
  }

  if (!loaded && typeof window !== "undefined") {
    setLoaded(true);
    load("", "");
    apiList<WorkCenterOption>("/work-centers")
      .then((res) => setWorkCenters(res.items))
      .catch(() => setWorkCenters([]));
  }

  function applyFilters(status: string, wc: string) {
    setStatusFilter(status);
    setWcFilter(wc);
    load(status, wc);
  }

  const wcOptions: SelectOption[] = [
    { value: "", label: "Все участки" },
    ...workCenters.map((w) => ({ value: w.id, label: w.name })),
  ];

  const overdueCount = rows.filter((r) => r.maintenanceOverdue).length;

  const columns: Column<MachineListRow>[] = [
    {
      key: "name",
      header: "Станок",
      cell: (m) => (
        <Link
          href={`/equipment/${m.id}`}
          className="font-medium text-brand-navy hover:text-brand-accent"
        >
          {m.name}
        </Link>
      ),
    },
    {
      key: "inventoryNo",
      header: "Инв. №",
      cell: (m) => <span className="tabular-nums">{m.inventoryNo}</span>,
    },
    {
      key: "kind",
      header: "Тип",
      cell: (m) => MACHINE_KIND_LABEL[m.kind],
    },
    {
      key: "workCenter",
      header: "Участок",
      cell: (m) => m.workCenterName,
    },
    {
      key: "status",
      header: "Статус",
      cell: (m) => (
        <Badge tone={MACHINE_STATUS_TONE[m.status]}>
          {MACHINE_STATUS_LABEL[m.status]}
          {m.openDowntimeReason
            ? ` · ${DOWNTIME_REASON_LABEL[m.openDowntimeReason]}`
            : ""}
        </Badge>
      ),
    },
    {
      key: "runningHours",
      header: "Моточасы",
      align: "right",
      cell: (m) => <span className="tabular-nums">{formatNumber(m.runningHours)}</span>,
    },
    {
      key: "nextMaintenance",
      header: "Ближайший ППР",
      align: "right",
      cell: (m) =>
        m.nextMaintenanceAt ? (
          <span
            className={
              m.maintenanceOverdue ? "font-semibold text-red-600" : "tabular-nums"
            }
          >
            {formatDate(m.nextMaintenanceAt)}
          </span>
        ) : (
          "—"
        ),
    },
  ];

  return (
    <div>
      <PageHeader
        title={t("nav.equipment")}
        subtitle="Парк станков, динамический статус, простои, ППР и OEE"
        actions={
          canManage ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus size={18} />
              Добавить станок
            </Button>
          ) : null
        }
      />

      {overdueCount > 0 && (
        <Card className="mb-4 border-red-200">
          <CardBody className="flex items-center gap-2 text-sm text-red-700">
            <AlertTriangle size={16} />
            Просрочено ППР: {overdueCount}. Запланируйте техническое обслуживание.
          </CardBody>
        </Card>
      )}

      <Card className="mb-4">
        <CardBody className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="sm:w-56">
            <Select
              label="Статус"
              options={STATUS_FILTER_OPTIONS}
              value={statusFilter}
              onChange={(e) => applyFilters(e.target.value, wcFilter)}
            />
          </div>
          <div className="sm:w-56">
            <Select
              label="Участок"
              options={wcOptions}
              value={wcFilter}
              onChange={(e) => applyFilters(statusFilter, e.target.value)}
            />
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="p-0 sm:p-2">
          {error ? (
            <EmptyState
              icon={AlertTriangle}
              title={t("common.error")}
              action={
                <Button variant="secondary" size="sm" onClick={() => load()}>
                  {t("common.retry")}
                </Button>
              }
            />
          ) : (
            <Table
              columns={columns}
              rows={rows}
              rowKey={(m) => m.id}
              loading={loading}
              empty={
                <EmptyState
                  icon={Gauge}
                  title="Нет станков"
                  description={
                    canManage
                      ? "Добавьте станок, чтобы вести учёт статусов, простоев и OEE."
                      : undefined
                  }
                />
              }
            />
          )}
        </CardBody>
      </Card>

      {canManage && (
        <CreateMachineModal
          open={createOpen}
          workCenters={workCenters}
          onClose={() => setCreateOpen(false)}
          onDone={() => {
            setCreateOpen(false);
            toast.success("Станок добавлен");
            load();
          }}
        />
      )}
    </div>
  );
}

// ------------------------------- Create modal -------------------------------

function CreateMachineModal({
  open,
  workCenters,
  onClose,
  onDone,
}: {
  open: boolean;
  workCenters: WorkCenterOption[];
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [inventoryNo, setInventoryNo] = useState("");
  const [serialNo, setSerialNo] = useState("");
  const [kind, setKind] = useState<MachineStatusCode | string>("CNC");
  const [workCenterId, setWorkCenterId] = useState("");
  const [intervalHours, setIntervalHours] = useState("");
  const [saving, setSaving] = useState(false);

  const wcOptions: SelectOption[] = [
    { value: "", label: "— выберите участок —" },
    ...workCenters.map((w) => ({ value: w.id, label: w.name })),
  ];

  function reset() {
    setName("");
    setInventoryNo("");
    setSerialNo("");
    setKind("CNC");
    setWorkCenterId("");
    setIntervalHours("");
  }

  function submit() {
    if (!name.trim() || !inventoryNo.trim() || !workCenterId) {
      toast.error("Укажите название, инв. № и участок");
      return;
    }
    setSaving(true);
    apiPost("/machines", {
      name: name.trim(),
      inventoryNo: inventoryNo.trim(),
      serialNo: serialNo.trim() || null,
      kind,
      workCenterId,
      maintenanceIntervalHours: intervalHours ? Number(intervalHours) : null,
    })
      .then(() => {
        setSaving(false);
        reset();
        onDone();
      })
      .catch((e) => {
        setSaving(false);
        toast.error(e instanceof ApiError ? e.message : "Ошибка создания");
      });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Новый станок"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Отмена
          </Button>
          <Button onClick={submit} loading={saving}>
            <Wrench size={18} />
            Создать
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <Input label="Название" value={name} onChange={(e) => setName(e.target.value)} />
        <Input
          label="Инвентарный №"
          value={inventoryNo}
          onChange={(e) => setInventoryNo(e.target.value)}
        />
        <Input
          label="Серийный №"
          value={serialNo}
          onChange={(e) => setSerialNo(e.target.value)}
          hint="Необязательно"
        />
        <Select
          label="Тип"
          options={KIND_OPTIONS}
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        />
        <Select
          label="Участок"
          options={wcOptions}
          value={workCenterId}
          onChange={(e) => setWorkCenterId(e.target.value)}
        />
        <Input
          label="Интервал ТО, моточасов"
          type="number"
          inputMode="numeric"
          min={0}
          value={intervalHours}
          onChange={(e) => setIntervalHours(e.target.value)}
          hint="Необязательно"
        />
      </div>
    </Modal>
  );
}
