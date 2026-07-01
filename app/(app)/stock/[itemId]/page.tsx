"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  AlertTriangle,
  Layers,
  History,
  Lock,
  PackageMinus,
} from "lucide-react";
import {
  apiGet,
  apiPost,
  apiDelete,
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
  Spinner,
  EmptyState,
  Table,
  useToast,
  type Column,
} from "@/components/ui";
import {
  MOVE_KIND_LABEL,
  MOVE_KIND_TONE,
  type StockItemDetail,
  type BatchDetailRow,
  type ReservationDetailRow,
  type MoveDetailRow,
} from "../_types";

export default function StockItemPage() {
  const params = useParams<{ itemId: string }>();
  const itemId = params?.itemId;
  const { t } = useLocale();
  const toast = useToast();
  const { user } = useCurrentUser();
  const canManage = user?.role === "WAREHOUSE" || user?.role === "ADMIN";

  const [detail, setDetail] = useState<StockItemDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<"none" | "notFound" | "generic">("none");
  const [loaded, setLoaded] = useState(false);

  const [issueOpen, setIssueOpen] = useState(false);
  const [releasing, setReleasing] = useState<string | null>(null);

  function load() {
    if (!itemId) return;
    setLoading(true);
    setError("none");
    apiGet<StockItemDetail>(`/stock/${itemId}/batches`)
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

  if (!loaded && typeof window !== "undefined" && itemId) {
    setLoaded(true);
    load();
  }

  function releaseReservation(id: string) {
    setReleasing(id);
    apiDelete(`/stock/reservations/${id}`)
      .then(() => {
        toast.success("Резерв освобождён");
        load();
      })
      .catch((e) => {
        toast.error(e instanceof ApiError ? e.message : "Ошибка освобождения");
      })
      .finally(() => setReleasing(null));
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
        title="Позиция не найдена"
        action={
          <Link href="/stock">
            <Button variant="secondary" size="sm">
              <ArrowLeft size={16} />
              К списку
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

  const batchColumns: Column<BatchDetailRow>[] = [
    { key: "batchNo", header: "№ плавки/партии", cell: (b) => b.batchNo },
    { key: "certNo", header: "Сертификат", cell: (b) => b.certNo ?? "—" },
    {
      key: "received",
      header: "Получено",
      align: "right",
      cell: (b) => formatNumber(b.qtyReceived),
    },
    {
      key: "reserved",
      header: "Резерв",
      align: "right",
      cell: (b) => formatNumber(b.qtyReserved),
    },
    {
      key: "issued",
      header: "Списано",
      align: "right",
      cell: (b) => formatNumber(b.qtyIssued),
    },
    {
      key: "available",
      header: "Доступно",
      align: "right",
      cell: (b) => (
        <span className={b.available <= 0 ? "text-slate-400" : "font-medium text-brand-navy"}>
          {formatNumber(b.available)}
        </span>
      ),
    },
    {
      key: "receivedAt",
      header: "Дата прихода",
      cell: (b) => formatDate(b.receivedAt),
    },
  ];

  const moveColumns: Column<MoveDetailRow>[] = [
    {
      key: "kind",
      header: "Тип",
      cell: (m) => (
        <Badge tone={MOVE_KIND_TONE[m.kind]}>{MOVE_KIND_LABEL[m.kind]}</Badge>
      ),
    },
    { key: "batchNo", header: "Партия", cell: (m) => m.batchNo },
    { key: "qty", header: "Кол-во", align: "right", cell: (m) => formatNumber(m.qty) },
    { key: "by", header: "Кто", cell: (m) => m.createdBy ?? "—" },
    { key: "at", header: "Когда", cell: (m) => formatDateTime(m.createdAt) },
  ];

  return (
    <div>
      <Link
        href="/stock"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-brand-slate hover:text-brand-navy"
      >
        <ArrowLeft size={16} />
        К списку ТМЦ
      </Link>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-semibold text-brand-navy sm:text-2xl">
              {detail.code}
            </h1>
            {detail.belowMin ? (
              <Badge tone="red">ниже минимума</Badge>
            ) : (
              <Badge tone="green">в норме</Badge>
            )}
          </div>
          <p className="mt-1 text-sm text-brand-slate">{detail.name}</p>
          <p className="mt-1 text-sm text-brand-navy">
            Доступно:{" "}
            <span className={detail.belowMin ? "font-semibold text-red-600" : "font-semibold"}>
              {formatNumber(detail.available)} {detail.unit}
            </span>
            {detail.minQty > 0 && (
              <span className="text-brand-slate">
                {" "}
                · мин. {formatNumber(detail.minQty)} {detail.unit}
              </span>
            )}
          </p>
        </div>
        {canManage && (
          <Button onClick={() => setIssueOpen(true)} disabled={detail.available <= 0}>
            <PackageMinus size={18} />
            Списать (FIFO)
          </Button>
        )}
      </div>

      {/* Batches */}
      <Card className="mb-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Layers size={16} />
              Партии (FIFO-порядок)
            </span>
          }
        />
        <CardBody className="p-0 sm:p-2">
          <Table
            columns={batchColumns}
            rows={detail.batches}
            rowKey={(b) => b.id}
            empty={<EmptyState title="Нет партий" description="Оприходуйте приход на складе." />}
          />
        </CardBody>
      </Card>

      {/* Active reservations */}
      <Card className="mb-4">
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <Lock size={16} />
              Активные резервы
            </span>
          }
        />
        <CardBody className="p-0">
          {detail.reservations.length === 0 ? (
            <EmptyState title="Нет активных резервов" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {detail.reservations.map((r) => (
                <ReservationRow
                  key={r.id}
                  reservation={r}
                  unit={detail.unit}
                  canManage={canManage}
                  releasing={releasing === r.id}
                  onRelease={() => releaseReservation(r.id)}
                />
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      {/* Move ledger */}
      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <History size={16} />
              Движения по складу
            </span>
          }
        />
        <CardBody className="p-0 sm:p-2">
          <Table
            columns={moveColumns}
            rows={detail.moves}
            rowKey={(m) => m.id}
            empty={<EmptyState title="Нет движений" />}
          />
        </CardBody>
      </Card>

      {canManage && (
        <IssueModal
          open={issueOpen}
          stockItemId={detail.id}
          available={detail.available}
          unit={detail.unit}
          onClose={() => setIssueOpen(false)}
          onDone={() => {
            setIssueOpen(false);
            toast.success("Списание проведено");
            load();
          }}
        />
      )}
    </div>
  );
}

// ------------------------------- Reservation row -------------------------------

function ReservationRow({
  reservation,
  unit,
  canManage,
  releasing,
  onRelease,
}: {
  reservation: ReservationDetailRow;
  unit: string;
  canManage: boolean;
  releasing: boolean;
  onRelease: () => void;
}) {
  return (
    <li className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
      <div>
        <p className="font-medium text-brand-navy">
          {reservation.orderNumber ? (
            <Link
              href={`/orders/${reservation.orderId}`}
              className="hover:text-brand-accent"
            >
              {reservation.orderNumber}
            </Link>
          ) : (
            "Заказ"
          )}
        </p>
        <p className="text-xs text-brand-slate">
          Партия {reservation.batchNo} · {formatNumber(reservation.qty)} {unit} ·{" "}
          {formatDate(reservation.createdAt)}
        </p>
      </div>
      {canManage && (
        <Button variant="secondary" size="sm" loading={releasing} onClick={onRelease}>
          Освободить
        </Button>
      )}
    </li>
  );
}

// ------------------------------- Issue modal -------------------------------

function IssueModal({
  open,
  stockItemId,
  available,
  unit,
  onClose,
  onDone,
}: {
  open: boolean;
  stockItemId: string;
  available: number;
  unit: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [qty, setQty] = useState("");
  const [taskId, setTaskId] = useState("");
  const [orderId, setOrderId] = useState("");
  const [saving, setSaving] = useState(false);

  function submit() {
    const qtyNum = Number(qty);
    if (!(qtyNum > 0)) {
      toast.error("Укажите количество");
      return;
    }
    setSaving(true);
    apiPost("/stock/issue", {
      stockItemId,
      qty: qtyNum,
      taskId: taskId.trim() || null,
      orderId: orderId.trim() || null,
    })
      .then(() => {
        setSaving(false);
        setQty("");
        setTaskId("");
        setOrderId("");
        onDone();
      })
      .catch((e) => {
        setSaving(false);
        toast.error(e instanceof ApiError ? e.message : "Ошибка списания");
      });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Списание материала (FIFO)"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Отмена
          </Button>
          <Button onClick={submit} loading={saving}>
            Списать
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <p className="text-sm text-brand-slate">
          Доступно к списанию: {formatNumber(available)} {unit}. Списание идёт по
          партиям в порядке прихода (FIFO).
        </p>
        <Input
          label="Количество"
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          value={qty}
          onChange={(e) => setQty(e.target.value)}
        />
        <Input
          label="ID производственного задания"
          value={taskId}
          onChange={(e) => setTaskId(e.target.value)}
          hint="Необязательно"
        />
        <Input
          label="ID заказа"
          value={orderId}
          onChange={(e) => setOrderId(e.target.value)}
          hint="Необязательно"
        />
      </div>
    </Modal>
  );
}
