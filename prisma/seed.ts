import "dotenv/config";
import { PrismaClient, type UserRole } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import bcrypt from "bcryptjs";

/**
 * Seed script — Prisma 7 via PrismaPg adapter (same as lib/db.ts).
 * Passwords hashed with bcryptjs — the SAME mechanism as the login route
 * (lib/auth/password.ts). Default password for all seeded users: "procasting123".
 */

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const DEFAULT_PASSWORD = "procasting123";

async function main() {
  const passwordHash = await bcrypt.hash(DEFAULT_PASSWORD, 10);

  // -------- Users (one per role) --------
  const userSpecs: Array<{ email: string; fullName: string; role: UserRole }> = [
    { email: "director@procasting.kz", fullName: "Директор PROCASTING", role: "DIRECTOR" },
    { email: "manager@procasting.kz", fullName: "Менеджер Сбыта", role: "MANAGER" },
    { email: "tech@procasting.kz", fullName: "Главный Технолог", role: "TECHNOLOGIST" },
    { email: "operator@procasting.kz", fullName: "Оператор Станка", role: "OPERATOR" },
    { email: "qc@procasting.kz", fullName: "Контролёр ОТК", role: "QC" },
    { email: "warehouse@procasting.kz", fullName: "Кладовщик", role: "WAREHOUSE" },
    { email: "admin@procasting.kz", fullName: "Администратор", role: "ADMIN" },
  ];

  const users = new Map<UserRole, string>();
  for (const spec of userSpecs) {
    const u = await prisma.user.upsert({
      where: { email: spec.email },
      update: { fullName: spec.fullName, role: spec.role, isActive: true },
      create: { ...spec, passwordHash },
    });
    users.set(spec.role, u.id);
  }
  const managerId = users.get("MANAGER")!;
  const directorId = users.get("DIRECTOR")!;

  // -------- Work centers (4 kinds) --------
  const wcSpecs = [
    { kind: "BLANKING" as const, name: "Заготовительный участок" },
    { kind: "MACHINING" as const, name: "Механический участок" },
    { kind: "WELDING" as const, name: "Сварочный участок" },
    { kind: "PAINTING" as const, name: "Покрасочный участок" },
  ];
  const workCenters = new Map<string, string>();
  for (const wc of wcSpecs) {
    const existing = await prisma.workCenter.findFirst({ where: { kind: wc.kind } });
    const row = existing
      ? existing
      : await prisma.workCenter.create({ data: wc });
    workCenters.set(wc.kind, row.id);
  }

  // -------- QC checkpoints (mandatory per machining + welding) --------
  await ensureCheckpoint(workCenters.get("MACHINING")!, "Контроль размеров");
  await ensureCheckpoint(workCenters.get("WELDING")!, "Контроль сварных швов");

  // -------- Product catalog --------
  const productSpecs = [
    { code: "VOR-NKT", name: "Воронка НКТ", unit: "шт", drawingNo: "ЧТ-001" },
    { code: "YAK-TRD", name: "Якорь трубодержатель", unit: "шт", drawingNo: "ЧТ-002" },
    { code: "FLN-100", name: "Фланец", unit: "шт", drawingNo: "ЧТ-003" },
    { code: "CNT-SHT", name: "Центратор штанговый", unit: "шт", drawingNo: "ЧТ-004" },
  ];
  const products = new Map<string, string>();
  for (const p of productSpecs) {
    const row = await prisma.productCatalog.upsert({
      where: { code: p.code },
      update: { name: p.name, unit: p.unit, drawingNo: p.drawingNo },
      create: p,
    });
    products.set(p.code, row.id);
  }

  // -------- Operation standards (norms) --------
  const standards: Array<{
    code: string;
    kind: "BLANKING" | "MACHINING" | "WELDING" | "PAINTING";
    normMinutes: number;
  }> = [
    { code: "VOR-NKT", kind: "BLANKING", normMinutes: 30 },
    { code: "VOR-NKT", kind: "MACHINING", normMinutes: 90 },
    { code: "VOR-NKT", kind: "WELDING", normMinutes: 60 },
    { code: "VOR-NKT", kind: "PAINTING", normMinutes: 20 },
    { code: "YAK-TRD", kind: "MACHINING", normMinutes: 120 },
    { code: "FLN-100", kind: "BLANKING", normMinutes: 15 },
    { code: "FLN-100", kind: "MACHINING", normMinutes: 45 },
    { code: "CNT-SHT", kind: "MACHINING", normMinutes: 75 },
  ];
  for (const s of standards) {
    const productId = products.get(s.code)!;
    await prisma.operationStandard.upsert({
      where: {
        productId_workCenterKind: { productId, workCenterKind: s.kind },
      },
      update: { normMinutes: s.normMinutes },
      create: { productId, workCenterKind: s.kind, normMinutes: s.normMinutes },
    });
  }

  // -------- Stock items (raw material) --------
  const stockSpecs = [
    { code: "ST-09G2S", name: "Сталь 09Г2С лист", unit: "кг", minQty: 500 },
    { code: "ST-40X", name: "Сталь 40Х круг", unit: "кг", minQty: 300 },
    { code: "PAINT-EP", name: "Эмаль эпоксидная", unit: "кг", minQty: 50 },
    { code: "ELEC-UONI", name: "Электроды УОНИ", unit: "кг", minQty: 100 },
  ];
  const stockItems = new Map<string, string>();
  for (const s of stockSpecs) {
    const row = await prisma.stockItem.upsert({
      where: { code: s.code },
      update: { name: s.name, unit: s.unit, minQty: s.minQty },
      create: s,
    });
    stockItems.set(s.code, row.id);
  }

  // -------- Bill of Materials (material norms per product unit) --------
  const bomSpecs: Array<{ product: string; stock: string; qtyPerUnit: number }> = [
    { product: "VOR-NKT", stock: "ST-09G2S", qtyPerUnit: 12 },
    { product: "VOR-NKT", stock: "ELEC-UONI", qtyPerUnit: 0.4 },
    { product: "VOR-NKT", stock: "PAINT-EP", qtyPerUnit: 0.3 },
    { product: "FLN-100", stock: "ST-40X", qtyPerUnit: 3.5 },
    { product: "YAK-TRD", stock: "ST-40X", qtyPerUnit: 8 },
    { product: "CNT-SHT", stock: "ST-09G2S", qtyPerUnit: 2.2 },
  ];
  for (const b of bomSpecs) {
    const productId = products.get(b.product)!;
    const stockItemId = stockItems.get(b.stock)!;
    await prisma.bomLine.upsert({
      where: { productId_stockItemId: { productId, stockItemId } },
      update: { qtyPerUnit: b.qtyPerUnit },
      create: { productId, stockItemId, qtyPerUnit: b.qtyPerUnit },
    });
  }

  // -------- Counterparties --------
  const cpSpecs = [
    { kind: "TOO" as const, name: "ТОО Тенгизшевройл", bin: "920140000084" },
    { kind: "TOO" as const, name: "АО Озенмунайгаз", bin: "990240005557" },
  ];
  const counterparties = new Map<string, string>();
  for (const cp of cpSpecs) {
    const existing = await prisma.counterparty.findFirst({ where: { name: cp.name } });
    const row = existing ?? (await prisma.counterparty.create({ data: cp }));
    counterparties.set(cp.name, row.id);
  }

  // -------- Orders + items --------
  await ensureOrder({
    number: "ORD-2026-001",
    counterpartyId: counterparties.get("ТОО Тенгизшевройл")!,
    managerId,
    createdById: directorId,
    deadline: new Date("2026-08-01"),
    items: [
      { code: "VOR-NKT", qty: 50, unitPrice: 45000 },
      { code: "FLN-100", qty: 200, unitPrice: 12000 },
    ],
    productMap: products,
  });

  await ensureOrder({
    number: "ORD-2026-002",
    counterpartyId: counterparties.get("АО Озенмунайгаз")!,
    managerId,
    createdById: managerId,
    deadline: new Date("2026-07-15"),
    items: [
      { code: "YAK-TRD", qty: 30, unitPrice: 88000 },
      { code: "CNT-SHT", qty: 120, unitPrice: 9500 },
    ],
    productMap: products,
  });

  console.log("Seed complete. Default password for all users: " + DEFAULT_PASSWORD);
}

async function ensureCheckpoint(workCenterId: string, name: string) {
  const existing = await prisma.qcCheckpoint.findFirst({
    where: { workCenterId, name },
  });
  if (existing) return existing;
  return prisma.qcCheckpoint.create({
    data: {
      workCenterId,
      name,
      isMandatory: true,
      checklistTemplate: { items: ["Визуальный осмотр", "Замер по чертежу"] },
    },
  });
}

async function ensureOrder(args: {
  number: string;
  counterpartyId: string;
  managerId: string;
  createdById: string;
  deadline: Date;
  items: Array<{ code: string; qty: number; unitPrice: number }>;
  productMap: Map<string, string>;
}) {
  const existing = await prisma.order.findUnique({ where: { number: args.number } });
  if (existing) return existing;

  return prisma.order.create({
    data: {
      number: args.number,
      counterpartyId: args.counterpartyId,
      managerId: args.managerId,
      createdById: args.createdById,
      deadline: args.deadline,
      items: {
        create: args.items.map((it) => ({
          productId: args.productMap.get(it.code)!,
          qty: it.qty,
          unitPrice: it.unitPrice,
          amount: it.qty * it.unitPrice,
        })),
      },
    },
  });
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
