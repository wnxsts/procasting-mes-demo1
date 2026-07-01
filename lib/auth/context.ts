import type { NextRequest } from "next/server";
import type { UserRole } from "@prisma/client";
import { verifyAccessToken } from "./jwt";

export const ACCESS_COOKIE = "access_token";

export interface AuthContext {
  userId: string;
  role: UserRole;
  fullName: string;
}

/**
 * Extract and verify the caller from either:
 *  - httpOnly cookie `access_token` (web), or
 *  - `Authorization: Bearer <token>` header (mobile/API clients).
 * Edge-safe (jose only). Returns null when unauthenticated.
 */
export async function getAuthContext(
  req: NextRequest,
): Promise<AuthContext | null> {
  const token = readToken(req);
  if (!token) return null;

  const claims = await verifyAccessToken(token);
  if (!claims) return null;

  return {
    userId: claims.sub,
    role: claims.role,
    fullName: claims.fullName,
  };
}

function readToken(req: NextRequest): string | null {
  const auth = req.headers.get("authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  const cookie = req.cookies.get(ACCESS_COOKIE)?.value;
  return cookie ?? null;
}
