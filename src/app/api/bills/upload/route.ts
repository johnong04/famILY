// Real handler for a bill the parent attaches, via the shared-state shim (see _shared/server.ts).
import { connection } from "next/server";
import { server } from "../../_shared/server";

export async function POST(request: Request) {
  await connection();
  return server().billUpload.POST(request);
}

export async function GET(request: Request) {
  await connection();
  return server().billUpload.GET(request);
}
