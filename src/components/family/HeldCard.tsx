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
  HOLD_REPEATED_ATTEMPT: "Many stopped attempts",
  HOLD_GUARDIAN_STORY: "The story does not add up",
  CONFIRM_NEW_PAYEE: "New payee",
  CONFIRM_HIGH_VALUE: "High value",
  CONFIRM_DAILY_VELOCITY: "Many payments today",
  CONFIRM_CUMULATIVE_PAYEE: "Several payments to one person",
};

/** What the family reads when we have no plain words yet. Never the raw code: it is the gate's, not theirs. */
const FLAGGED = "Flagged by the gate";

function flag(reasonCode: string): string {
  return FLAG[reasonCode] ?? FLAGGED;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "1 Sep". UTC on purpose: the seeded dates are UTC and must read the same on every machine. */
function shortDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

function ordinal(n: number): string {
  const rest = n % 100;
  const suffix = rest >= 11 && rest <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th";
  return `${n}${suffix}`;
}

/** The parent's words, cut so a rambling turn cannot push the rail off the screen. */
function said(turnText: string): string {
  const clean = turnText.trim();
  return clean.length <= 160 ? clean : `${clean.slice(0, 160).trimEnd()}…`;
}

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
  tip,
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
  /** The reviewed tip for this turn's scam shape, if the classifier named one. Advice only. */
  tip?: { label: string; advice: string } | null;
  busy?: boolean;
  error?: string;
  onResolve: (id: string, decision: "approve" | "deny" | "call") => void;
}) {
  const d = a.decision;
  const i = d.intent;
  const scam = d.reasonCode === "HOLD_SCAM_SIGNAL";
  const calling = a.status === "call";
  // These two codes need a call first (the route answers 409 otherwise), so Approve appears only
  // once the family has called. The card and the API must agree, or the button is a lie.
  const needsCall = scam || d.reasonCode === "HOLD_REPEATED_ATTEMPT";
  const canApprove = (!needsCall || calling) && i.payeeName != null && i.amountSen != null;
  const leaving = phase !== undefined;
  const today = a.todayCount ?? 0;

  let states: RailStates = railForApproval(a);
  if (leaving) states = ["done", "done", "done", phase === 1 ? "done" : "pend"];

  const ev: [RailEvidence, RailEvidence, RailEvidence, RailEvidence] = [
    { title: PROV[i.provenance] ?? "Source not known", sub: clock(d.decidedAt) },
    { title: "1 flag, other rules passed", sub: flag(d.reasonCode) },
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
          <Code>{flag(d.reasonCode)}</Code>
        </div>
        <Lead a={a} />
        {a.turnText && (
          <p className="held-said">
            Aminah said: <q>{said(a.turnText)}</q>
          </p>
        )}
        {(a.payeeMasked || a.lastSentSen != null) && (
          <p className="held-note">
            {a.payeeMasked && `Account ${a.payeeMasked}`}
            {a.payeeMasked && a.lastSentSen != null && ", "}
            {a.lastSentSen != null && `last sent ${formatRMText(a.lastSentSen)}`}
            {a.lastSentSen != null && a.lastSentAt && ` on ${shortDate(a.lastSentAt)}`}
          </p>
        )}
        {a.guardian && a.guardian.trail.length > 0 && (
          <div className="held-note" data-guardian={a.guardian.verdict}>
            {a.guardian.verdict === "raise" && <p>{a.guardian.headline}</p>}
            <ul>
              {a.guardian.trail.map((s, n) => (
                <li key={`${s.step}-${n}`} data-finding={s.finding}>
                  <b>{s.step}</b>: {s.detail}
                </li>
              ))}
            </ul>
            {a.guardian.question && <p>{a.guardian.question}</p>}
          </div>
        )}
        {today >= 2 && (
          <p className="held-note">
            This is the {ordinal(today)} approval today.
            {a.todayTotalSen != null && a.todayTotalSen > 0 && ` ${formatRMText(a.todayTotalSen)} approved since 8am`}
          </p>
        )}
        {tip && (
          <div className="tip">
            <b>{tip.label}</b>
            <p>{tip.advice}</p>
          </div>
        )}
        {d.verdict === "hold" && !leaving && (
          <p className="held-said">
            Call Mum on her saved number and ask who asked her for this. famILY will never ask you to approve by SMS, link
            or phone call.
          </p>
        )}
        {scam && !leaving && (i.payeeName == null || i.amountSen == null) && (
          <p className="held-note">No payee or amount was given, so there is nothing to approve. Call Aminah first.</p>
        )}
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

/** A tip with no decision behind it: the model chose something that was not a payment. Read only, on purpose. */
export function NoticeCard({
  notice,
}: {
  notice: { id: string; label: string; summary: string; advice: string };
}) {
  return (
    <section className="pnl held rise" aria-live="polite" aria-label="Scam warning" data-notice={notice.id}>
      <div className="held-l">
        <div className="held-top">
          <Chip tone="hold">Scam warning</Chip>
          <Code>{notice.label}</Code>
        </div>
        <p className="why">
          <b>Mum may be talking to a scammer. Nothing was sent.</b> {notice.summary}
        </p>
        <div className="tip">
          <p>{notice.advice}</p>
        </div>
      </div>
    </section>
  );
}

export function EmptyHeld() {  return (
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
    { title: "1 flag, other rules passed", sub: flag(d.reasonCode) },
    { title: `Approved by ${a.resolvedBy ?? "family"}`, sub: "Just now" },
    { title: "Sent", sub: a.execution?.ref ?? "Done" },
  ];
  return (
    <section className="pnl focal paid rise" aria-live="polite" aria-label="Payment sent" data-reason={d.reasonCode}>
      <div className="held-top">
        <Chip tone="allow">Paid</Chip>
        <Code>{a.execution?.ref ?? "Done"}</Code>
      </div>
      <p className="paid-t">
        Paid {sen != null ? formatRMText(sen) : "the amount"} to {i.payeeName ?? "the payee"}. Aminah has been told.
      </p>
      <Rail states={["done", "done", "done", "done"]} evidence={ev} size="hero" className="held-rail seq" />
    </section>
  );
}
