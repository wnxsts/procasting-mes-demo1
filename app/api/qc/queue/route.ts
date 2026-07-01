import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { withRole } from "@/lib/auth/guards";
import { okList } from "@/lib/http";

export const runtime = "nodejs";

/**
 * GET /api/qc/queue — tasks awaiting quality control (status QC_HOLD), with
 * their order/item/work-center context. [QC, DIRECTOR, ADMIN]
 */
export const GET = withRole(["QC", "DIRECTOR", "ADMIN"])(
  async (_req: NextRequest) => {
    const tasks = await prisma.productionTask.findMany({
      where: { status: "QC_HOLD" },
      orderBy: { updatedAt: "asc" },
      select: {
        id: true,
        seq: true,
        status: true,
        requiresQc: true,
        finishedAt: true,
        workCenterId: true,
        workCenter: { select: { id: true, name: true, kind: true } },
        orderItem: {
          select: {
            id: true,
            qty: true,
            drawingNo: true,
            product: { select: { id: true, code: true, name: true } },
            order: { select: { id: true, number: true, deadline: true } },
          },
        },
        inspections: {
          where: { result: null },
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            id: true,
            checkpoint: {
              select: {
                id: true,
                name: true,
                isMandatory: true,
                checklistTemplate: true,
              },
            },
          },
        },
      },
    });

    // QC (контролёр) has no access to /api/qc/checkpoints (TECHNOLOGIST-only),
    // so the checklist template must travel with the queue. Resolve the QC
    // checkpoint for each task's work center (prefer mandatory, oldest first)
    // and attach it. The inspection form renders the real checklist from here.
    const workCenterIds = Array.from(
      new Set(tasks.map((t) => t.workCenterId)),
    );
    const checkpoints = await prisma.qcCheckpoint.findMany({
      where: { workCenterId: { in: workCenterIds } },
      orderBy: [{ isMandatory: "desc" }, { createdAt: "asc" }],
      select: {
        id: true,
        name: true,
        isMandatory: true,
        checklistTemplate: true,
        workCenterId: true,
      },
    });

    // First checkpoint per work center (mandatory wins due to the orderBy).
    const checkpointByWc = new Map<string, (typeof checkpoints)[number]>();
    checkpoints.forEach((c) => {
      if (!checkpointByWc.has(c.workCenterId)) {
        checkpointByWc.set(c.workCenterId, c);
      }
    });

    const data = tasks.map((t) => {
      // Prefer the checkpoint already bound to an open inspection; otherwise
      // fall back to the work-center checkpoint. null when none exists →
      // the form degrades to a free-form note.
      const openCp = t.inspections[0]?.checkpoint ?? null;
      const wcCp = checkpointByWc.get(t.workCenterId) ?? null;
      const checkpoint = openCp ?? wcCp;
      return {
        id: t.id,
        seq: t.seq,
        status: t.status,
        requiresQc: t.requiresQc,
        finishedAt: t.finishedAt,
        workCenter: t.workCenter,
        orderItem: {
          id: t.orderItem.id,
          qty: t.orderItem.qty,
          drawingNo: t.orderItem.drawingNo,
          product: t.orderItem.product,
          order: t.orderItem.order,
        },
        openInspection: t.inspections[0]
          ? { id: t.inspections[0].id, checkpoint: openCp }
          : null,
        checkpoint: checkpoint
          ? {
              id: checkpoint.id,
              name: checkpoint.name,
              isMandatory: checkpoint.isMandatory,
              checklistTemplate: checkpoint.checklistTemplate,
            }
          : null,
      };
    });

    return okList(data);
  },
);
