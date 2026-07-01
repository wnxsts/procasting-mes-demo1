import type { Prisma, PrismaClient } from "@prisma/client";

/**
 * Append-only audit trail. Pass either the root prisma client or a tx client
 * so the audit row commits atomically with the mutation it records.
 *
 * Capture the OLD state BEFORE the update and put it into `diff` (e.g.
 * { before, after }) — never read it back after the write.
 */

type Db = PrismaClient | Prisma.TransactionClient;

export interface AuditInput {
  actorId: string;
  action: string;
  entity: string;
  entityId: string;
  diff?: Prisma.InputJsonValue;
}

export async function logAudit(db: Db, input: AuditInput): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: input.actorId,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId,
      diff: input.diff,
    },
  });
}
