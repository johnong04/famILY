// GET /api/scam — the scam tips the family has not been shown a decision for. Read-only: the tips
// are written once per turn by the chat route and nothing here can move money.

import type { ScamNotice } from "@/server/scam/notice";
import { listNotices } from "@/server/scam/notice";
import { json } from "./http";

export async function GET(): Promise<Response> {
  return json({ notices: listNotices() satisfies ScamNotice[] });
}
