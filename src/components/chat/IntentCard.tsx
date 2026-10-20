"use client";

import { useState } from "react";
import type { Approval, Decision } from "@/lib/contract";
import { formatRMText } from "@/lib/format";
import { Button } from "../ui/Button";
import { Chip, type ChipTone } from "../ui/Chip";
import { Money } from "../ui/Money";
import { Rail, railForApproval, railForDecision } from "../ui/Rail";

function view(d: Decision, a: Approval | undefined) {
  const rail = a ? railForApproval(a) : railForDecision(d);
  let tone: ChipTone = "hold";
  let label = "Waiting for Ethan";
  let note = "Nothing has been sent.";
  if (a?.status === "approved") {
    tone = "allow";
    label = "Done";
    note = a.execution ? `Sent. Reference ${a.execution.ref}.` : "Sent.";
  } else if (a?.status === "denied") {
    tone = "block";
    label = "Stopped";
    note = "Ethan said no. Nothing was sent.";
  } else if (a?.status === "expired") {
    tone = "block";
    label = "Stopped";
    note = "It was not answered in time. Nothing was sent.";
  } else if (a?.status === "call") {
    label = "Ethan will call you";
  } else if (!a) {
    if (d.verdict === "allow") {
      tone = "allow";
      label = "Done";
      note = "Sent.";
    } else if (d.verdict === "block") {
      tone = "block";
      label = "Stopped";
      note = "Nothing was sent.";
    }
  }
  return { rail, tone, label, note };
}

/** The focal object of the chat: what I understood, the rail, and the verdict. Driven only by contract fields. */
export function IntentCard({ decision, approval, condensed }: { decision: Decision; approval?: Approval; condensed?: boolean }) {
  const d = decision;
  const { rail, tone, label, note } = view(d, approval);
  const i = d.intent;
  const scam = d.reasonCode === "HOLD_SCAM_SIGNAL";
  const [told, setTold] = useState(false);
  const open = !approval || approval.status === "pending" || approval.status === "call";

  // Beside Family / Money / Arena the card is a quiet one-line status; the full card lives on /chat and the focal Family panel.
  if (condensed) {
    return (
      <div className="intent mini" data-reason={d.reasonCode} data-tone={tone}>
        <Chip tone={tone}>{label}</Chip>
        <span>{scam ? "Possible scam" : [i.payeeName, i.amountSen != null ? formatRMText(i.amountSen) : null].filter(Boolean).join(" ")}</span>
      </div>
    );
  }
  return (
    <div className={`intent rise${scam ? " scam" : ""}`} data-reason={d.reasonCode} data-tone={tone}>
      {scam ? <h3 className="scam-h">Stop. This may be a scam.</h3> : <h3 className="intent-h">I understood</h3>}
      {!scam && i.payeeName && (
        <div className="r">
          <span>Paying</span>
          {i.payeeName}
        </div>
      )}
      {!scam && i.amountSen != null && (
        <div className="r">
          <span>Amount</span>
          <Money sen={i.amountSen} />
        </div>
      )}
      <p className="why">{d.reason}</p>
      <Rail states={rail} />
      <div className="verdict" aria-live="polite">
        <Chip tone={tone}>{label}</Chip>
        <span className="note">{note}</span>
      </div>
      {scam && open && (
        <Button variant="pri" icon="phone" onClick={() => setTold(true)} disabled={told}>
          {told ? "Ethan has been told" : "Call Ethan"}
        </Button>
      )}
      {scam && told && <p className="note">Wait for his call before you do anything.</p>}
    </div>
  );
}
