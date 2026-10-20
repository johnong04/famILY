"use client";

import type { Approval } from "@/lib/contract";
import { formatRMText } from "@/lib/format";
import { Button, Code, GoButton } from "../ui/Button";
import { Money } from "../ui/Money";
import { Chip } from "../ui/Chip";
import { Rail, railForApproval, type RailEvidence, type RailStates } from "../ui/Rail";

const FLAG: Record<string, string> = {
  HOLD_UNUSUAL_BILL: "Unusual bill",
  HOLD_SCAM_SIGNAL: "Scam wording",
  CONFIRM_NEW_PAYEE: "New payee",
  CONFIRM_HIGH_VALUE: "High value",
  CONFIRM_DAILY_VELOCITY: "Many payments today",
};

const PROV: Record<string, string> = {
  typed: "Typed by Aminah",
  saved: "Saved payee list",
  document: "From a document",
  third_party: "From a third party",
  unknown: "Source not known",
};

export function clock(iso: string) {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function heldFor(iso: string, now: number) {
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  return m < 1 ? "Held under a minute" : `Held ${m} min`;
}

/** Plain-language sentence: payee and amount in bold when the intent has them. */
function Lead({ a }: { a: Approval }) {
  const { intent: i, reason } = a.decision;
  // Bold lead only when the engine's sentence does not already state the amount.
  if (i.payeeName && i.amountSen != null && !reason.includes(formatRMText(i.amountSen))) {
    return (
      <p className="why">
        <b>
          {i.payeeName}, {formatRMText(i.amountSen)}.
        </b>{" "}
        {reason}
      </p>
    );
  }
  // Otherwise bold the first sentence so the sentence leads like the comp.
  const cut = reason.indexOf(". ");
  if (cut < 0 || cut > 80) return <p className="why">{reason}</p>;
  return (
    <p className="why">
      <b>{reason.slice(0, cut + 1)}</b> {reason.slice(cut + 2)}
    </p>
  );
}

/** The focal object of the Family view. Re-rendered from every poll; nothing is cached here. */
export function HeldCard({
  approval: a,
  now,
  phase,
  primary = true,
  busy,
  error,
  onResolve,
}: {
  approval: Approval;
  now: number;
  /** Approve sequence: 0 = Family lit, 1 = Paid lit. Undefined = normal. */
  phase?: 0 | 1;
  /** Only the first card is the focal object (saffron button, strong border); later ones recede. */
  primary?: boolean;
  busy?: boolean;
  error?: string;
  onResolve: (id: string, decision: "approve" | "deny" | "call") => void;
}) {
  const d = a.decision;
  const i = d.intent;
  const scam = d.reasonCode === "HOLD_SCAM_SIGNAL";
  const canApprove = !scam && i.payeeName != null && i.amountSen != null;
  const calling = a.status === "call";
  const leaving = phase !== undefined;

  let states: RailStates = railForApproval(a);
  if (leaving) states = ["done", "done", "done", phase === 1 ? "done" : "pend"];

  const ev: [RailEvidence, RailEvidence, RailEvidence, RailEvidence] = [
    { title: PROV[i.provenance] ?? "Source not known", sub: clock(d.decidedAt) },
    { title: "1 flag, other rules passed", sub: FLAG[d.reasonCode] ?? d.reasonCode },
    leaving
      ? { title: "Approved by Ethan", sub: "Just now" }
      : { title: calling ? "Calling Aminah" : "Waiting for you", sub: heldFor(d.decidedAt, now) },
    phase === 1 ? { title: "Sent", sub: a.execution?.ref ?? "Done" } : { title: "Not yet", sub: "Nothing has moved" },
  ];

  const off = busy || leaving;
  const onCall = () => onResolve(d.id, "call");

  return (
    <section className={`pnl held rise${primary ? " focal" : ""}`} aria-live="polite" data-reason={d.reasonCode} aria-label="Payment held for you">
      <div className="held-l">
        <div className="held-top">
          <Chip tone={leaving ? "allow" : "hold"}>{leaving ? "Approved" : calling ? "Calling Aminah" : "Held for you"}</Chip>
          <Code>{d.reasonCode}</Code>
        </div>
        <Lead a={a} />
        {scam && !leaving && <p className="held-note">No payee or amount was given, so there is nothing to approve. Call Aminah first.</p>}
        <Rail states={states} evidence={ev} size={primary ? "hero" : undefined} className={`held-rail${leaving ? " seq" : ""}`} />
        {error && (
          <p className="held-err" role="alert">
            {error} Nothing was sent.
          </p>
        )}
      </div>
      <div className="held-act">
        {primary && i.amountSen != null && <Money sen={i.amountSen} className="held-amt" />}
        {canApprove ? (
          primary ? (
            <GoButton big disabled={off} onClick={() => onResolve(d.id, "approve")}>
              Approve
            </GoButton>
          ) : (
            <Button variant="sec" disabled={off} onClick={() => onResolve(d.id, "approve")}>
              Approve
            </Button>
          )
        ) : (
          <Button variant={primary ? "pri" : "sec"} icon="phone" disabled={off} onClick={onCall}>
            Call Aminah
          </Button>
        )}
        <Button variant="sec" disabled={off} onClick={() => onResolve(d.id, "deny")}>
          Deny
        </Button>
        {canApprove && (
          <Button variant="ghost" icon="phone" disabled={off} onClick={onCall}>
            Call Aminah
          </Button>
        )}
      </div>
    </section>
  );
}

export function EmptyHeld() {
  return (
    <section className="pnl focal held-empty hatch" aria-live="polite">
      <p>Nothing is waiting for you.</p>
      <span>New payments that need a family check will appear here.</span>
    </section>
  );
}

/** Payoff after Approve: all four nodes lit for a few seconds before the card collapses into History. */
export function PaidCard({ approval: a }: { approval: Approval }) {
  const d = a.decision;
  const i = d.intent;
  const sen = a.execution?.amountSen ?? i.amountSen;
  const ev: [RailEvidence, RailEvidence, RailEvidence, RailEvidence] = [
    { title: PROV[i.provenance] ?? "Source not known", sub: clock(d.decidedAt) },
    { title: "1 flag, other rules passed", sub: FLAG[d.reasonCode] ?? d.reasonCode },
    { title: `Approved by ${a.resolvedBy ?? "family"}`, sub: "Just now" },
    { title: "Sent", sub: a.execution?.ref ?? "Done" },
  ];
  return (
    <section className="pnl focal paid rise" aria-live="polite" aria-label="Payment sent" data-reason={d.reasonCode}>
      <div className="held-top">
        <Chip tone="allow">Paid</Chip>
        <Code>{a.execution?.ref ?? d.reasonCode}</Code>
      </div>
      <p className="paid-t">
        Paid {sen != null ? formatRMText(sen) : "the amount"} to {i.payeeName ?? "the payee"}. Aminah has been told.
      </p>
      <Rail states={["done", "done", "done", "done"]} evidence={ev} size="hero" className="held-rail seq" />
    </section>
  );
}
