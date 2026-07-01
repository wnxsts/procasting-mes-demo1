import type { NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { verifyPassword } from "@/lib/auth/password";
import { signAccessToken } from "@/lib/auth/jwt";
import { ACCESS_COOKIE } from "@/lib/auth/context";
import { ok, fail } from "@/lib/http";

export const runtime = "nodejs";

const bodySchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// Secure cookie is gated on explicit ENABLE_HTTPS, NOT NODE_ENV.
function secureCookies(): boolean {
  return process.env.ENABLE_HTTPS === "true";
}

export async function POST(req: NextRequest) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return fail(400, "INVALID_BODY", "Неверный формат запроса");
  }
  const { email, password } = parsed.data;

  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
  });
  if (!user || !user.isActive) {
    return fail(401, "INVALID_CREDENTIALS", "Неверный email или пароль");
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    return fail(401, "INVALID_CREDENTIALS", "Неверный email или пароль");
  }

  const accessToken = await signAccessToken({
    userId: user.id,
    role: user.role,
    fullName: user.fullName,
  });

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const res = ok({
    accessToken,
    user: { id: user.id, fullName: user.fullName, role: user.role },
  });

  res.cookies.set(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    secure: secureCookies(),
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 8, // 8h, matches JWT TTL
  });

  return res;
}
