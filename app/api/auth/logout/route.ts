import { ACCESS_COOKIE } from "@/lib/auth/context";
import { ok } from "@/lib/http";

export const runtime = "nodejs";

export async function POST() {
  const res = ok({ loggedOut: true });
  res.cookies.set(ACCESS_COOKIE, "", {
    httpOnly: true,
    secure: process.env.ENABLE_HTTPS === "true",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return res;
}
