import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthContext } from "@/lib/auth/context";
import { ok, fail } from "@/lib/http";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const auth = await getAuthContext(req);
  if (!auth) {
    return fail(401, "UNAUTHENTICATED", "Требуется авторизация");
  }

  const user = await prisma.user.findUnique({
    where: { id: auth.userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      isActive: true,
      lastLoginAt: true,
    },
  });
  if (!user || !user.isActive) {
    return fail(401, "UNAUTHENTICATED", "Пользователь не найден");
  }

  return ok({ user });
}
