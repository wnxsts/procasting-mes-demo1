import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthContext, ACCESS_COOKIE } from "@/lib/auth/context";
import { signAccessToken } from "@/lib/auth/jwt";
import { ok, fail } from "@/lib/http";

export const runtime = "nodejs";

/**
 * Re-issue an access token for a still-valid session. The presented token must
 * verify (via getAuthContext) and the user must remain active.
 */
export async function POST(req: NextRequest) {
  const auth = await getAuthContext(req);
  if (!auth) {
    return fail(401, "UNAUTHENTICATED", "Сессия недействительна");
  }

  const user = await prisma.user.findUnique({
    where: { id: auth.userId },
    select: { id: true, fullName: true, role: true, isActive: true },
  });
  if (!user || !user.isActive) {
    return fail(401, "UNAUTHENTICATED", "Пользователь неактивен");
  }

  const accessToken = await signAccessToken({
    userId: user.id,
    role: user.role,
    fullName: user.fullName,
  });

  const res = ok({
    accessToken,
    user: { id: user.id, fullName: user.fullName, role: user.role },
  });
  res.cookies.set(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    secure: process.env.ENABLE_HTTPS === "true",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 8,
  });
  return res;
}
