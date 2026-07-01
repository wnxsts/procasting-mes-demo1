import { SignJWT, jwtVerify, type JWTPayload } from "jose";
import type { UserRole } from "@prisma/client";

/**
 * Edge-safe JWT (HS256) via jose. Works in both Node API routes and Edge
 * middleware. JWT_SECRET is exposed to the Edge runtime via next.config env.
 */

export interface AccessTokenClaims extends JWTPayload {
  sub: string; // userId
  role: UserRole;
  fullName: string;
}

const ACCESS_TOKEN_TTL = "8h";

function getSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("JWT_SECRET is not configured");
  }
  return new TextEncoder().encode(secret);
}

export async function signAccessToken(claims: {
  userId: string;
  role: UserRole;
  fullName: string;
}): Promise<string> {
  return new SignJWT({ role: claims.role, fullName: claims.fullName })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.userId)
    .setIssuedAt()
    .setExpirationTime(ACCESS_TOKEN_TTL)
    .sign(getSecret());
}

export async function verifyAccessToken(
  token: string,
): Promise<AccessTokenClaims | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret(), {
      algorithms: ["HS256"],
    });
    if (
      typeof payload.sub !== "string" ||
      typeof payload.role !== "string" ||
      typeof payload.fullName !== "string"
    ) {
      return null;
    }
    return payload as AccessTokenClaims;
  } catch {
    return null;
  }
}
