import type { Digest } from "@/server/digest/weekly";
import { Panel } from "../ui/Panel";

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** The weekly digest from /api/digest: plain sentences, and the demo date they were built for. */
export function DigestCard({ digest }: { digest: Digest | null }) {
  return (
    <Panel title="This week" meta={digest ? `To ${day(digest.asOf)}` : "Checking"} className="quiet">
      {digest === null ? (
        <p className="log-empty">Checking the week.</p>
      ) : (
        <ul className="digest">
          {digest.lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
