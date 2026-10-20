// Real handler for CONTRACT.md v1. connection() keeps Next from prerendering it at build time,
// which would freeze the scoreboard at the numbers present when the app was built.
import { connection } from "next/server";
import { getScoreboard } from "@/server/routes/arena";

export async function GET() {
  await connection();
  return getScoreboard();
}
