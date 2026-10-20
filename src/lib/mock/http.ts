import { NextResponse } from "next/server";
import type { z } from "zod";
import type { ApiError } from "@/lib/contract";

export function apiError(status: number, code: string, message: string) {
  const body: ApiError = { error: { code, message } };
  return NextResponse.json(body, { status });
}

/** Parse and validate a JSON body. Returns the value or a 400 ApiError response (fail closed). */
export async function readBody<S extends z.ZodType>(req: Request, schema: S): Promise<{ ok: true; data: z.infer<S> } | { ok: false; res: Response }> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return { ok: false, res: apiError(400, "bad_json", "Body must be JSON. Nothing was sent.") };
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return { ok: false, res: apiError(400, "bad_request", "Request does not match the contract. Nothing was sent.") };
  return { ok: true, data: parsed.data };
}
