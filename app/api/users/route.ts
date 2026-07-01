import type { NextRequest } from "next/server";
import type { Prisma, UserRole } from "@prisma/client";
import { prisma } from "@/lib/db";
import { withRole } from "@/lib/auth/guards";
import { okList } from "@/lib/http";

export const runtime = "nodejs";

const ROLE_VALUES: UserRole[] = [
  "DIRECTOR",
  "MANAGER",
  "TECHNOLOGIST",
  "OPERATOR",
  "QC",
  "WAREHOUSE",
  "ADMIN",
];

/**
 * GET /api/users?role= — active users for assignment selects.
 * Returns ONLY {id, fullName, role} — never email/passwordHash (PII).
 * Used to populate manager/operator/inspector dropdowns.
 */
export const GET = withRole([
  "DIRECTOR",
  "MANAGER",
  "TECHNOLOGIST",
  "QC",
  "WAREHOUSE",
  "ADMIN",
])(async (req: NextRequest) => {
  const roleParam = req.nextUrl.searchParams.get("role")?.trim();
  const where: Prisma.UserWhereInput = { isActive: true };
  if (roleParam && (ROLE_VALUES as string[]).includes(roleParam)) {
    where.role = roleParam as UserRole;
  }

  const rows = await prisma.user.findMany({
    where,
    orderBy: { fullName: "asc" },
    select: { id: true, fullName: true, role: true },
  });

  return okList(rows, rows.length);
});
