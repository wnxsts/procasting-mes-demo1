import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import type { UserRole } from "@prisma/client";
import { getAuthContext, type AuthContext } from "./context";
import { fail } from "../http";

/**
 * Route handler signature that receives the verified AuthContext.
 * `ctx` carries Next.js route params (the second arg in App Router handlers).
 */
export type AuthedHandler<C = unknown> = (
  req: NextRequest,
  auth: AuthContext,
  ctx: C,
) => Promise<NextResponse> | NextResponse;

/**
 * Wrap a route handler with authentication + role check.
 * Returns 401 when unauthenticated, 403 when the role is not allowed.
 * Layer-1 (coarse) authorization. Use assertSelfOrRole for layer-2 (context).
 *
 * Usage:
 *   export const POST = withRole(["MANAGER", "ADMIN"])(async (req, auth) => {...});
 */
export function withRole<C = unknown>(roles: UserRole[]) {
  return (handler: AuthedHandler<C>) =>
    async (req: NextRequest, ctx: C): Promise<NextResponse> => {
      const auth = await getAuthContext(req);
      if (!auth) {
        return fail(401, "UNAUTHENTICATED", "Требуется авторизация");
      }
      if (roles.length > 0 && !roles.includes(auth.role)) {
        return fail(403, "FORBIDDEN", "Недостаточно прав");
      }
      return handler(req, auth, ctx);
    };
}

/**
 * Any authenticated user (no role restriction).
 */
export function withAuth<C = unknown>(handler: AuthedHandler<C>) {
  return withRole<C>([])(handler);
}

/**
 * Layer-2 contextual check: allow if the caller owns the resource
 * (userId === ownerId) OR has one of the elevated roles.
 * Throws a ForbiddenError to be caught by the route, keeping handlers terse.
 */
export class ForbiddenError extends Error {
  readonly code = "FORBIDDEN";
  constructor(message = "Недостаточно прав") {
    super(message);
    this.name = "ForbiddenError";
  }
}

export function assertSelfOrRole(
  auth: AuthContext,
  ownerId: string,
  elevatedRoles: UserRole[],
): void {
  if (auth.userId === ownerId) return;
  if (elevatedRoles.includes(auth.role)) return;
  throw new ForbiddenError();
}
