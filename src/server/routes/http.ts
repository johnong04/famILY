// Two helpers shared by every route: the JSON response, and the `{ error: { code, message } }` body
// CONTRACT.md fixes for a 4xx. Nothing here touches money.

export function json<T>(body: T, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

export function fail(status: number, code: string, message: string): Response {
  return json({ error: { code, message } }, status);
}

/** Parsed JSON body, or undefined when it is missing or not an object. */
export async function body(request: Request): Promise<Record<string, unknown> | undefined> {
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined;
    return parsed as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/** `?period=month` and friends. Absent or unknown returns the fallback. */
export function query(request: Request, key: string): string | null {
  return new URL(request.url).searchParams.get(key);
}

/**
 * The dynamic segment of `/api/approvals/[id]/resolve`. Next passes it in the second argument
 * (a Promise since Next 15); a direct call from a test may pass the id in the path only.
 */
export async function pathParam(
  request: Request,
  context: { params?: Promise<Record<string, string>> | Record<string, string> } | undefined,
  name: string,
): Promise<string> {
  const params = await context?.params;
  const fromContext = params?.[name];
  if (fromContext) return fromContext;
  const parts = new URL(request.url).pathname.split("/").filter(Boolean);
  return parts.at(-2) ?? "";
}
