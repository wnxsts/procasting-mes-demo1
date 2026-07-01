import { NextResponse, type NextRequest } from "next/server";
import type { Prisma, MachineStatus } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { withAuth, withRole } from "@/lib/auth/guards";
import { okList, ok, fail } from "@/lib/http";
import {
  createMachine,
  listMachines,
  MachineError,
} from "@/lib/services/machine.service";

export const runtime = "nodejs";

const STATUS_VALUES: MachineStatus[] = [
  "RUNNING",
  "IDLE",
  "MAINTENANCE",
  "BREAKDOWN",
];

/**
 * GET /api/machines?workCenterId=&status=&view=
 *  - default (lookup): {id, name, inventoryNo, kind, status, workCenterId} —
 *    consumed by the production assignment selects. DO NOT change this shape.
 *  - view=cards (equipment park): full MachineListRow with running hours,
 *    maintenance schedule and current downtime.
 */
export const GET = withAuth(async (req: NextRequest) => {
  const workCenterId = req.nextUrl.searchParams.get("workCenterId")?.trim();
  const statusParam = req.nextUrl.searchParams.get("status")?.trim();
  const view = req.nextUrl.searchParams.get("view")?.trim();

  const statusFilter =
    statusParam && (STATUS_VALUES as string[]).includes(statusParam)
      ? (statusParam as MachineStatus)
      : undefined;

  if (view === "cards") {
    const rows = await listMachines({
      status: statusFilter,
      workCenterId: workCenterId || undefined,
    });
    return okList(rows, rows.length);
  }

  const where: Prisma.MachineWhereInput = {};
  if (workCenterId) where.workCenterId = workCenterId;
  if (statusFilter) where.status = statusFilter;

  const rows = await prisma.machine.findMany({
    where,
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      inventoryNo: true,
      kind: true,
      status: true,
      workCenterId: true,
    },
  });

  return okList(rows, rows.length);
});

// ------------------------------- POST (create card) -------------------------------

const createSchema = z.object({
  name: z.string().min(1),
  inventoryNo: z.string().min(1),
  serialNo: z.string().nullable().optional(),
  kind: z.enum(["CNC", "LATHE", "MILLING", "LASER", "OTHER"]),
  workCenterId: z.string().min(1),
  maintenanceIntervalHours: z.number().int().positive().nullable().optional(),
});

export const POST = withRole(["TECHNOLOGIST", "ADMIN"])(
  async (req: NextRequest, auth): Promise<NextResponse> => {
    const parsed = createSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return fail(400, "INVALID_BODY", "Неверный формат карточки станка", {
        issues: parsed.error.issues,
      });
    }
    try {
      const machine = await createMachine({
        name: parsed.data.name,
        inventoryNo: parsed.data.inventoryNo,
        serialNo: parsed.data.serialNo ?? null,
        kind: parsed.data.kind,
        workCenterId: parsed.data.workCenterId,
        maintenanceIntervalHours: parsed.data.maintenanceIntervalHours ?? null,
        actorId: auth.userId,
      });
      return ok(
        { ...machine, runningHours: Number(machine.runningHours) },
        undefined,
        { status: 201 },
      );
    } catch (e) {
      if (e instanceof MachineError) {
        const status = e.code === "INV_TAKEN" ? 409 : 400;
        return fail(status, e.code, e.message);
      }
      throw e;
    }
  },
);
