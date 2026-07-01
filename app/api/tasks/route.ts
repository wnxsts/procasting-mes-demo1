import { type NextRequest } from "next/server";
import type { Prisma, TaskStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withAuth } from "@/lib/auth/guards";
import { okList } from "@/lib/http";

export const runtime = "nodejs";

const TASK_STATUSES: TaskStatus[] = [
  "PENDING",
  "RESERVED",
  "IN_PROGRESS",
  "QC_HOLD",
  "QC_PASSED",
  "DONE",
  "REWORK",
  "CANCELLED",
];

// ------------------------------- GET (list) -------------------------------

export const GET = withAuth(async (req: NextRequest) => {
  const url = req.nextUrl;
  const statusParam = url.searchParams.get("status");
  const assigneeId = url.searchParams.get("assigneeId")?.trim();
  const machineId = url.searchParams.get("machineId")?.trim();
  const workCenterId = url.searchParams.get("workCenterId")?.trim();
  const page = Math.max(
    1,
    Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1,
  );
  const pageSize = 20;

  const where: Prisma.ProductionTaskWhereInput = {};
  if (statusParam && (TASK_STATUSES as string[]).includes(statusParam)) {
    where.status = statusParam as TaskStatus;
  }
  if (assigneeId) where.assigneeId = assigneeId;
  if (machineId) where.machineId = machineId;
  if (workCenterId) where.workCenterId = workCenterId;

  const [rows, total] = await Promise.all([
    prisma.productionTask.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        orderItem: {
          select: {
            id: true,
            qty: true,
            product: { select: { id: true, code: true, name: true } },
            order: { select: { id: true, number: true } },
          },
        },
        workCenter: { select: { id: true, kind: true, name: true } },
        machine: { select: { id: true, name: true, inventoryNo: true } },
        assignee: { select: { id: true, fullName: true } },
      },
    }),
    prisma.productionTask.count({ where }),
  ]);

  return okList(rows, total);
});
