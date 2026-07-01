import { NextResponse } from "next/server";

/**
 * Unified JSON response envelope. All API routes use these helpers.
 * Lists return { data: [...], total } — never a bare array.
 * Keys are camelCase throughout.
 */

export function ok<T>(
  data: T,
  extra?: Record<string, unknown>,
  init?: { status?: number },
): NextResponse {
  return NextResponse.json(
    { ok: true, data, ...(extra ?? {}) },
    { status: init?.status ?? 200 },
  );
}

export function okList<T>(
  data: T[],
  total?: number,
  extra?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json({
    ok: true,
    data,
    total: total ?? data.length,
    ...(extra ?? {}),
  });
}

export function fail(
  status: number,
  code: string,
  message: string,
  extra?: Record<string, unknown>,
): NextResponse {
  return NextResponse.json(
    { ok: false, error: { code, message }, ...(extra ?? {}) },
    { status },
  );
}
