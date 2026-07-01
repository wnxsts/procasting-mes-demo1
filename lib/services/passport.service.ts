import { Prisma } from "@prisma/client";
import type {
  PrismaClient,
  ProductPassport,
  PassportStatus,
} from "@prisma/client";
import QRCode from "qrcode";
import { prisma } from "@/lib/db";
import { logAudit } from "@/lib/services/audit.service";

/**
 * MODULE 3 — Digital Product Passport / traceability service.
 *
 * Unit of account is the PIECE (per-unit): one ProductPassport per physical
 * unit of an order item (qty passports), each with a unique UID. Passports are
 * created when the route is generated (task.service.generateRoute) and travel
 * with the unit through the shop floor, accumulating an append-only
 * PassportEvent timeline + media (photos / certificates) and, on QC PASS, a
 * QC_PASSED event. Material/heat traceability links back to a StockBatch.
 *
 * Append-only invariant: PassportEvent rows are NEVER updated or deleted —
 * each operation appends a new row (chronology). Status changes (REWORK /
 * SCRAPPED) never delete the passport (defect traceability is preserved).
 */

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export class PassportServiceError extends Error {
  constructor(
    readonly code:
      | "PASSPORT_NOT_FOUND"
      | "ORDER_ITEM_NOT_FOUND"
      | "BATCH_NOT_FOUND"
      | "INVALID_INPUT",
    message: string,
  ) {
    super(message);
    this.name = "PassportServiceError";
  }
}

// ------------------------------ UID helpers ------------------------------

/**
 * Deterministic, human-readable UID per unit:
 *   CP-<orderNumber>-<itemSeq>-<unit>
 * orderNumber is sanitized to an UID-safe token (uppercase A-Z0-9, "-"). itemSeq
 * is the 1-based position of the item within its order (stable); unit is the
 * 1-based piece index. The (uid) column is @unique, so generation is idempotent
 * via skipDuplicates / catch-P2002 — re-running never duplicates passports.
 */
function sanitizeToken(raw: string): string {
  const cleaned = raw
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "X";
}

function buildUid(orderNumber: string, itemSeq: number, unit: number): string {
  return `CP-${sanitizeToken(orderNumber)}-${itemSeq}-${unit}`;
}

// ----------------------------- generatePassports -----------------------------

/**
 * Create one passport per physical unit of an order item (qty passports).
 * Idempotent: if any passport already exists for the item, the existing set is
 * returned unchanged (no duplication). Runs in the caller's transaction so it
 * commits atomically with route generation.
 *
 * The UID embeds the order number + the item's 1-based sequence within the
 * order, so UIDs are stable and globally unique. createMany + skipDuplicates
 * guards against a concurrent double-call on the unique uid column.
 */
export async function generatePassports(
  tx: Tx,
  orderItemId: string,
): Promise<ProductPassport[]> {
  const item = await tx.orderItem.findUnique({
    where: { id: orderItemId },
    select: {
      id: true,
      qty: true,
      orderId: true,
      order: {
        select: {
          number: true,
          items: { select: { id: true }, orderBy: { createdAt: "asc" } },
        },
      },
    },
  });
  if (!item) {
    throw new PassportServiceError(
      "ORDER_ITEM_NOT_FOUND",
      "Позиция заказа не найдена",
    );
  }

  // Idempotency: already generated → return the existing set.
  const existing = await tx.productPassport.findMany({
    where: { orderItemId },
    orderBy: { uid: "asc" },
  });
  if (existing.length > 0) return existing;

  // 1-based position of this item within its order (stable UID component).
  const itemSeq =
    item.order.items.findIndex((i) => i.id === orderItemId) + 1 || 1;

  const qty = Math.max(0, item.qty);
  if (qty === 0) return [];

  const data: Prisma.ProductPassportCreateManyInput[] = [];
  for (let unit = 1; unit <= qty; unit += 1) {
    data.push({
      uid: buildUid(item.order.number, itemSeq, unit),
      orderItemId,
      status: "ACTIVE",
    });
  }

  await tx.productPassport.createMany({ data, skipDuplicates: true });

  return tx.productPassport.findMany({
    where: { orderItemId },
    orderBy: { uid: "asc" },
  });
}

// -------------------------------- appendEvent --------------------------------

export interface AppendEventInput {
  eventType: string;
  taskId?: string | null;
  workCenter?: string | null;
  operatorName?: string | null;
  machineInvNo?: string | null;
  params?: Prisma.InputJsonValue;
}

/**
 * Append a single timeline event to a passport. Append-only — never updates an
 * existing event. Runs in the caller's transaction.
 */
export async function appendEvent(
  tx: Tx,
  passportId: string,
  input: AppendEventInput,
) {
  return tx.passportEvent.create({
    data: {
      passportId,
      eventType: input.eventType,
      taskId: input.taskId ?? null,
      workCenter: input.workCenter ?? null,
      operatorName: input.operatorName ?? null,
      machineInvNo: input.machineInvNo ?? null,
      params: input.params,
    },
  });
}

/**
 * Append the same event to every passport of an order item (per-unit fan-out).
 * Used by the QC PASS hook. No-op when the item has no passports (safe). Runs
 * in the caller's transaction.
 */
export async function appendEventForItem(
  tx: Tx,
  orderItemId: string,
  input: AppendEventInput,
): Promise<number> {
  const passports = await tx.productPassport.findMany({
    where: { orderItemId },
    select: { id: true },
  });
  for (const p of passports) {
    await appendEvent(tx, p.id, input);
  }
  return passports.length;
}

// -------------------------------- attachMedia --------------------------------

export interface AttachMediaInput {
  // INCOMING | STAGE | WELD_MACRO | QC | CERT
  kind: string;
  // TODO(infra): object storage (MinIO/S3). For now accept a data URL from a
  // file input OR an external URL. No upload pipeline yet — pragmatic by design.
  url: string;
  caption?: string | null;
  uploadedById: string;
}

export async function attachMedia(passportId: string, input: AttachMediaInput) {
  if (!input.url || !input.url.trim()) {
    throw new PassportServiceError("INVALID_INPUT", "URL медиа обязателен");
  }
  return prisma.$transaction(async (tx) => {
    const passport = await tx.productPassport.findUnique({
      where: { id: passportId },
      select: { id: true },
    });
    if (!passport) {
      throw new PassportServiceError("PASSPORT_NOT_FOUND", "Паспорт не найден");
    }
    const media = await tx.passportMedia.create({
      data: {
        passportId,
        kind: input.kind,
        url: input.url,
        caption: input.caption ?? null,
        uploadedById: input.uploadedById,
      },
    });
    await logAudit(tx, {
      actorId: input.uploadedById,
      action: "PASSPORT_MEDIA_ADD",
      entity: "ProductPassport",
      entityId: passportId,
      diff: { mediaId: media.id, kind: input.kind },
    });
    return media;
  });
}

export async function listMedia(passportId: string) {
  return prisma.passportMedia.findMany({
    where: { passportId },
    orderBy: { createdAt: "asc" },
    include: { uploadedBy: { select: { id: true, fullName: true } } },
  });
}

// -------------------------------- linkMaterial -------------------------------

export interface LinkMaterialInput {
  stockBatchId?: string | null;
  materialGrade?: string | null;
  materialHeatNo?: string | null;
  actorId: string;
}

/**
 * Link a passport to a stock batch (heat / certificate) for raw-material
 * traceability. Captures the OLD state BEFORE the update for the audit diff.
 */
export async function linkMaterial(passportId: string, input: LinkMaterialInput) {
  return prisma.$transaction(async (tx) => {
    const before = await tx.productPassport.findUnique({
      where: { id: passportId },
      select: { stockBatchId: true, materialGrade: true, materialHeatNo: true },
    });
    if (!before) {
      throw new PassportServiceError("PASSPORT_NOT_FOUND", "Паспорт не найден");
    }

    if (input.stockBatchId) {
      const batch = await tx.stockBatch.findUnique({
        where: { id: input.stockBatchId },
        select: { id: true },
      });
      if (!batch) {
        throw new PassportServiceError("BATCH_NOT_FOUND", "Партия не найдена");
      }
    }

    const updated = await tx.productPassport.update({
      where: { id: passportId },
      data: {
        ...(input.stockBatchId !== undefined
          ? { stockBatchId: input.stockBatchId }
          : {}),
        ...(input.materialGrade !== undefined
          ? { materialGrade: input.materialGrade }
          : {}),
        ...(input.materialHeatNo !== undefined
          ? { materialHeatNo: input.materialHeatNo }
          : {}),
      },
    });

    await appendEvent(tx, passportId, {
      eventType: "MATERIAL_LINKED",
      params: {
        stockBatchId: updated.stockBatchId,
        materialGrade: updated.materialGrade,
        materialHeatNo: updated.materialHeatNo,
      },
    });

    await logAudit(tx, {
      actorId: input.actorId,
      action: "PASSPORT_MATERIAL_LINK",
      entity: "ProductPassport",
      entityId: passportId,
      diff: {
        before,
        after: {
          stockBatchId: updated.stockBatchId,
          materialGrade: updated.materialGrade,
          materialHeatNo: updated.materialHeatNo,
        },
      },
    });

    return updated;
  });
}

// --------------------------------- setStatus ---------------------------------

export async function setStatus(
  passportId: string,
  status: PassportStatus,
  actorId: string,
) {
  return prisma.$transaction(async (tx) => {
    const before = await tx.productPassport.findUnique({
      where: { id: passportId },
      select: { status: true },
    });
    if (!before) {
      throw new PassportServiceError("PASSPORT_NOT_FOUND", "Паспорт не найден");
    }
    const updated = await tx.productPassport.update({
      where: { id: passportId },
      data: { status },
    });
    await appendEvent(tx, passportId, {
      eventType: "STATUS_CHANGED",
      params: { from: before.status, to: status },
    });
    await logAudit(tx, {
      actorId,
      action: "PASSPORT_STATUS",
      entity: "ProductPassport",
      entityId: passportId,
      diff: { from: before.status, to: status },
    });
    return updated;
  });
}

// ------------------------------- getByUid (full) -----------------------------

/**
 * Full passport for the traceability showcase: identifiers, material + heat +
 * certificate, manufacturing parameters (operators/machine/date), the
 * append-only event timeline, media, and the QC conclusion (derived from the
 * inspections of related production tasks). Decimal → Number throughout.
 */
/**
 * Resolve a passport's UID from a segment that may be either the passport id
 * (cuid) or the uid itself. Returns null when nothing matches.
 */
export async function resolveUid(idOrUid: string): Promise<string | null> {
  const p = await prisma.productPassport.findFirst({
    where: { OR: [{ id: idOrUid }, { uid: idOrUid }] },
    select: { uid: true },
  });
  return p?.uid ?? null;
}

/** Full passport accepting either the id or the uid as the lookup key. */
export async function getByIdOrUid(idOrUid: string) {
  const uid = await resolveUid(idOrUid);
  if (!uid) return null;
  return getByUid(uid);
}

export async function getByUid(uid: string) {
  const passport = await prisma.productPassport.findUnique({
    where: { uid },
    include: {
      orderItem: {
        include: {
          product: { select: { id: true, code: true, name: true, unit: true } },
          order: {
            select: {
              id: true,
              number: true,
              status: true,
              counterparty: { select: { id: true, name: true } },
            },
          },
          tasks: {
            orderBy: { seq: "asc" },
            include: {
              workCenter: { select: { id: true, kind: true, name: true } },
              machine: { select: { id: true, name: true, inventoryNo: true } },
              assignee: { select: { id: true, fullName: true } },
              inspections: {
                orderBy: { createdAt: "asc" },
                include: {
                  checkpoint: { select: { id: true, name: true } },
                  inspector: { select: { id: true, fullName: true } },
                  defects: true,
                },
              },
            },
          },
        },
      },
      stockBatch: {
        include: { stockItem: { select: { id: true, code: true, name: true } } },
      },
      events: { orderBy: { occurredAt: "asc" } },
      media: {
        orderBy: { createdAt: "asc" },
        include: { uploadedBy: { select: { id: true, fullName: true } } },
      },
    },
  });
  if (!passport) return null;

  const item = passport.orderItem;

  // Manufacturing parameters: distinct operators + machines across the route,
  // and the latest finishedAt as the manufactured date when not set explicitly.
  const operators = Array.from(
    new Map(
      item.tasks
        .filter((tk) => tk.assignee)
        .map((tk) => [tk.assignee!.id, tk.assignee!.fullName]),
    ).values(),
  );
  const machines = Array.from(
    new Map(
      item.tasks
        .filter((tk) => tk.machine)
        .map((tk) => [
          tk.machine!.id,
          { name: tk.machine!.name, inventoryNo: tk.machine!.inventoryNo },
        ]),
    ).values(),
  );
  const finishTimes = item.tasks
    .map((tk) => tk.finishedAt)
    .filter((d): d is Date => !!d)
    .sort((a, b) => a.getTime() - b.getTime());
  const manufacturedAt =
    passport.manufacturedAt ?? finishTimes[finishTimes.length - 1] ?? null;

  // QC conclusion: flatten inspections across all tasks of the item.
  const inspections = item.tasks.flatMap((tk) =>
    tk.inspections.map((insp) => ({
      id: insp.id,
      taskSeq: tk.seq,
      workCenter: tk.workCenter.name,
      checkpoint: insp.checkpoint.name,
      inspector: insp.inspector?.fullName ?? null,
      result: insp.result,
      measurements: insp.measurements,
      passedAt: insp.passedAt,
      defects: insp.defects.map((d) => ({
        id: d.id,
        type: d.type,
        description: d.description,
        severity: d.severity,
      })),
    })),
  );
  const allPassed =
    inspections.length > 0 &&
    inspections.every(
      (i) => i.result === "PASS" || i.result === "CONDITIONAL",
    );
  const hasFail = inspections.some(
    (i) => i.result === "FAIL_REWORK" || i.result === "FAIL_SCRAP",
  );
  const qcVerdict: "PASSED" | "FAILED" | "PENDING" = hasFail
    ? "FAILED"
    : allPassed
      ? "PASSED"
      : "PENDING";

  return {
    id: passport.id,
    uid: passport.uid,
    status: passport.status,
    createdAt: passport.createdAt,
    manufacturedAt,
    conclusion: passport.conclusion,
    // identifiers / linkage
    orderItem: {
      id: item.id,
      qty: item.qty,
      drawingNo: item.drawingNo,
      product: item.product,
      order: {
        id: item.order.id,
        number: item.order.number,
        status: item.order.status,
        counterparty: item.order.counterparty,
      },
    },
    // raw material / heat / certificate
    material: {
      grade: passport.materialGrade,
      heatNo: passport.materialHeatNo,
      stockBatchId: passport.stockBatchId,
      batch: passport.stockBatch
        ? {
            id: passport.stockBatch.id,
            batchNo: passport.stockBatch.batchNo,
            certNo: passport.stockBatch.certNo,
            certMediaId: passport.stockBatch.certMediaId,
            receivedAt: passport.stockBatch.receivedAt,
            stockItem: passport.stockBatch.stockItem,
          }
        : null,
    },
    // manufacturing parameters
    manufacturing: { operators, machines },
    // route (production history backbone)
    route: item.tasks.map((tk) => ({
      id: tk.id,
      seq: tk.seq,
      status: tk.status,
      workCenter: tk.workCenter.name,
      workCenterKind: tk.workCenter.kind,
      machine: tk.machine
        ? { name: tk.machine.name, inventoryNo: tk.machine.inventoryNo }
        : null,
      assignee: tk.assignee?.fullName ?? null,
      startedAt: tk.startedAt,
      finishedAt: tk.finishedAt,
    })),
    // append-only timeline
    events: passport.events.map((e) => ({
      id: e.id,
      eventType: e.eventType,
      taskId: e.taskId,
      workCenter: e.workCenter,
      operatorName: e.operatorName,
      machineInvNo: e.machineInvNo,
      params: e.params,
      occurredAt: e.occurredAt,
    })),
    // media gallery
    media: passport.media.map((m) => ({
      id: m.id,
      kind: m.kind,
      url: m.url,
      caption: m.caption,
      uploadedBy: m.uploadedBy?.fullName ?? null,
      createdAt: m.createdAt,
    })),
    // quality control conclusion
    qc: { verdict: qcVerdict, inspections },
  };
}

// -------------------------------- listPassports ------------------------------

export interface ListPassportsParams {
  orderItemId?: string;
  uid?: string;
  status?: PassportStatus;
  page?: number;
  pageSize?: number;
}

export interface PassportListRow {
  id: string;
  uid: string;
  status: PassportStatus;
  materialGrade: string | null;
  materialHeatNo: string | null;
  manufacturedAt: Date | null;
  productCode: string;
  productName: string;
  orderId: string;
  orderNumber: string;
  createdAt: Date;
}

export async function listPassports(
  params: ListPassportsParams,
): Promise<{ rows: PassportListRow[]; total: number }> {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 50));

  const where: Prisma.ProductPassportWhereInput = {
    ...(params.orderItemId ? { orderItemId: params.orderItemId } : {}),
    ...(params.status ? { status: params.status } : {}),
    ...(params.uid
      ? { uid: { contains: params.uid, mode: "insensitive" } }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.productPassport.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        orderItem: {
          select: {
            product: { select: { code: true, name: true } },
            order: { select: { id: true, number: true } },
          },
        },
      },
    }),
    prisma.productPassport.count({ where }),
  ]);

  const rows: PassportListRow[] = items.map((p) => ({
    id: p.id,
    uid: p.uid,
    status: p.status,
    materialGrade: p.materialGrade,
    materialHeatNo: p.materialHeatNo,
    manufacturedAt: p.manufacturedAt,
    productCode: p.orderItem.product.code,
    productName: p.orderItem.product.name,
    orderId: p.orderItem.order.id,
    orderNumber: p.orderItem.order.number,
    createdAt: p.createdAt,
  }));

  return { rows, total };
}

// ----------------------------------- QR -------------------------------------

/**
 * Server-side QR code for a passport UID. Returns either a PNG buffer or an SVG
 * string. The encoded payload is the UID itself, so a scan resolves through the
 * existing /api/scan passport-uid path.
 */
export async function passportQr(
  uid: string,
  format: "png" | "svg" = "png",
): Promise<{ body: Buffer | string; contentType: string }> {
  if (format === "svg") {
    const svg = await QRCode.toString(uid, {
      type: "svg",
      margin: 1,
      width: 256,
    });
    return { body: svg, contentType: "image/svg+xml" };
  }
  const png = await QRCode.toBuffer(uid, {
    type: "png",
    margin: 1,
    width: 256,
  });
  return { body: png, contentType: "image/png" };
}

/** Resolve a passport's internal id from its UID (route helper). */
export async function passportIdByUid(db: Db, uid: string): Promise<string | null> {
  const p = await db.productPassport.findUnique({
    where: { uid },
    select: { id: true },
  });
  return p?.id ?? null;
}
