import { type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { getAuthContext } from "@/lib/auth/context";
import { passportQr } from "@/lib/services/passport.service";

export const runtime = "nodejs";

type RouteCtx = { params: Promise<{ id: string }> };

/**
 * GET /api/passports/:id/qr?format=png|svg — QR code encoding the passport UID
 * (so a scan resolves through /api/scan). The :id segment accepts either the
 * passport id (cuid) or its UID. Returns an image, not the JSON envelope, so it
 * can be used directly as an <img src>. Auth is enforced inline.
 */
export async function GET(req: NextRequest, ctx: RouteCtx): Promise<Response> {
  const auth = await getAuthContext(req);
  if (!auth) {
    return new Response("Unauthorized", { status: 401 });
  }

  const { id } = await ctx.params;
  const format = req.nextUrl.searchParams.get("format") === "svg" ? "svg" : "png";

  // Resolve the UID: the segment may be the passport id or already the uid.
  const passport = await prisma.productPassport.findFirst({
    where: { OR: [{ id }, { uid: id }] },
    select: { uid: true },
  });
  if (!passport) {
    return new Response("Not Found", { status: 404 });
  }

  const { body, contentType } = await passportQr(passport.uid, format);
  // Buffer -> Uint8Array for a Web Response body (Edge/Node compatible).
  const payload = typeof body === "string" ? body : new Uint8Array(body);
  return new Response(payload, {
    status: 200,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": "public, max-age=3600",
    },
  });
}
