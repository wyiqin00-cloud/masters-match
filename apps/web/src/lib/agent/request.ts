import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import type { z } from "zod";

export type ParsedRequest<T> = { ok: true; data: T } | { ok: false; response: NextResponse };

/**
 * Read and validate a JSON request body. Unreadable JSON and a body that is not an object
 * are client errors (400), never a 500 from deep inside a route.
 */
export async function parseRequest<T extends z.ZodTypeAny>(
  req: NextRequest,
  schema: T,
  errorMessage: string
): Promise<ParsedRequest<z.infer<T>>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { ok: false, response: NextResponse.json({ error: errorMessage }, { status: 400 }) };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, response: NextResponse.json({ error: errorMessage }, { status: 400 }) };
  }
  return { ok: true, data: parsed.data };
}
