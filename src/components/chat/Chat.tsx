"use client";

import { usePathname } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Approval, ApprovalsResponse, ChatResponse, Message } from "@/lib/contract";
import { Icon } from "../ui/Icon";
import { BudgetBar } from "./BudgetBar";
import { IntentCard } from "./IntentCard";

const QUICK = ["Pay my TNB bill", "How much did I spend on groceries?", "Send Ethan RM300"];
const KEY = "family.session";

/** The shape POST /api/bills/upload answers with. Declared here: that module is server-only. */
type UploadResponse = {
  ok: boolean;
  fields: { billerName: string | null; amountDue: string | null } | null;
  match: { amountSen: number; mismatches: { field: string; label: string }[] } | null;
};

const rm = (sen: number) => `RM${(sen / 100).toFixed(2)}`;

function newId() {
  return `s_${Math.random().toString(36).slice(2, 10)}`;
}

function sessionId(): string {
  try {
    const have = localStorage.getItem(KEY);
    if (have) return have;
    const made = newId();
    localStorage.setItem(KEY, made);
    return made;
  } catch {
    return newId();
  }
}

/** Saffron for every RM amount inside agent prose. */
function withAmounts(text: string): ReactNode {
  return text.split(/(RM[\d,]+(?:\.\d{2})?)/g).map((part, n) => (/^RM\d/.test(part) ? <u key={n}>{part}</u> : <Fragment key={n}>{part}</Fragment>));
}

export function Chat() {
  const route = usePathname();
  const full = route === "/chat"; // other routes show the chat as a quiet companion column
  const [sid, setSid] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [approvals, setApprovals] = useState<Map<string, Approval>>(new Map());
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const local = useRef(0);

  // Session + transcript.
  useEffect(() => {
    const id = sessionId();
    fetch(`/api/chat?sessionId=${encodeURIComponent(id)}`)
      .then((r) => (r.ok ? (r.json() as Promise<{ messages: Message[] }>) : Promise.reject(new Error("load"))))
      .then((j) => {
        setSid(id);
        setMessages(j.messages);
      })
      .catch(() => {
        setSid(id);
        setFailed(true);
      });
  }, []);

  // Approvals every 2s: a decision made on the Family panel flips the card here.
  useEffect(() => {
    let live = true;
    const tick = () =>
      fetch("/api/approvals")
        .then((r) => (r.ok ? (r.json() as Promise<ApprovalsResponse>) : null))
        .then((j) => {
          if (!j || !live) return;
          setApprovals(new Map([...j.pending, ...j.resolved].map((a) => [a.decision.id, a])));
        })
        .catch(() => {});
    tick();
    const t = setInterval(tick, 2000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, []);

  const toEnd = useCallback(() => end.current?.scrollIntoView({ block: "end" }), []);
  useEffect(() => {
    toEnd();
  }, [messages, busy, failed, toEnd]);

  const send = useCallback(
    async (raw: string) => {
      const t = raw.trim();
      if (!t || busy || !sid) return;
      setBusy(true);
      setFailed(false);
      setText("");
      const mine: Message = { id: `local_${++local.current}`, role: "parent", text: t, at: new Date().toISOString() };
      setMessages((m) => [...m, mine]);
      try {
        const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sessionId: sid, text: t }) });
        if (!r.ok) throw new Error("chat");
        const j = (await r.json()) as ChatResponse;
        // The real backend echoes the parent's own turn; the optimistic bubble above already shows it.
        setMessages((m) => [...m, ...j.messages.filter((x) => x.role !== "parent")]);
        if (j.pending) {
          // A correction returns the same pending decision, updated: show it now, the poll confirms it.
          const p = j.pending;
          setApprovals((prev) => {
            const next = new Map(prev);
            const have = next.get(p.id);
            next.set(p.id, have ? { ...have, decision: p } : { decision: p, status: "pending", resolvedBy: null, resolvedAt: null, execution: null });
            return next;
          });
        }
      } catch {
        setFailed(true);
      } finally {
        setBusy(false);
      }
    },
    [busy, sid],
  );

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void send(text);
  };

  // A bill the parent photographed or saved. The backend reads the fields and matches them against
  // the bank's own record; the screen only repeats what came back. Nothing is paid from here.
  const onFile = async (picked: File) => {
    if (!sid || reading) return;
    setReading(true);
    setFailed(false);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(String(fr.result).split(",")[1] ?? "");
        fr.onerror = () => reject(new Error("read"));
        fr.readAsDataURL(picked);
      });
      const r = await fetch("/api/bills/upload", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sessionId: sid, base64, mediaType: picked.type || "image/png" }),
      });
      if (!r.ok) throw new Error("upload");
      const j = (await r.json()) as UploadResponse;
      const text = !j.ok
        ? "I could not read that file. Nothing has been sent."
        : !j.fields
          ? "I could not read that bill. Nothing has been sent."
          : j.match && j.match.mismatches.length > 0
            ? `I read a ${j.fields.billerName ?? "bill"} bill for ${j.match.amountSen ? rm(j.match.amountSen) : "an unknown amount"}. ${j.match.mismatches.map((m) => m.label).join(" ")} Nothing has been sent.`
            : `I read your ${j.fields.billerName ?? "bill"} bill for ${j.match ? rm(j.match.amountSen) : j.fields.amountDue ?? "an unknown amount"}. It matches your account. Say "pay this" and I will pay it.`;
      setMessages((m) => [...m, { id: `local_doc_${++local.current}`, role: "agent", text, at: new Date().toISOString() }]);
    } catch {
      setFailed(true);
    } finally {
      setReading(false);
      if (file.current) file.current.value = "";
    }
  };

  const lastId = messages[messages.length - 1]?.id;

  return (
    <section className={`chat${full ? "" : " side"}`} aria-label="Chat with Mak Aminah's assistant">
      <div className="chat-h">
        <div className="word">
          fam<em>ILY</em>
        </div>
        <div className="who">
          <span className="dot" aria-hidden="true" />
          Mak Aminah&apos;s assistant
        </div>
      </div>
      <div className="feed" role="log" aria-label="Conversation">
        {full && <h1 className="chat-h1">Chat with Mak Aminah&apos;s assistant</h1>}
        {messages.length === 0 && !failed && (
          <>
            <p className="ag greet">Good morning, Mak Aminah. Ask me to pay a bill, send money, or tell you what you spent.</p>
            <div className="quick stack" role="group" aria-label="Suggestions">
              {QUICK.map((q) => (
                <button key={q} type="button" disabled={busy} onClick={() => void send(q)}>
                  {q}
                </button>
              ))}
            </div>
          </>
        )}
        {messages.map((m) => {
          if (m.role === "parent") return <div key={m.id} className="me">{m.text}</div>;
          if (m.role === "system" && /^Held for/.test(m.text)) return null; // the card chip already says it
          if (m.role === "system") {
            return (
              <p key={m.id} className="sys">
                <Icon name="clock" />
                {m.text}
              </p>
            );
          }
          // A correction keeps the intent id, so its decision id matches the old held approval. A turn whose
          // own decision allowed it already paid; the old approval belongs to the earlier message only.
          const live = m.decision && m.decision.verdict !== "allow" ? approvals.get(m.decision.id) : undefined;
          const dec = live?.decision ?? m.decision;
          const act = dec?.intent.action;
          const showCard = dec && (act === "transfer" || act === "pay_bill" || dec.verdict === "block");
          // The "I will not pay it until..." line is only live while the approval is open.
          const closed = live && (live.status === "approved" || live.status === "denied" || live.status === "expired");
          const line = closed ? (live.status === "approved" ? "Paid." : "Not paid.") : m.text;
          return (
            <Fragment key={m.id}>
              <p className={`ag${closed ? " done" : ""}`}>{withAmounts(line)}</p>
              {showCard && <IntentCard decision={dec} approval={live} condensed={!full} />}
              {act === "query_spend" && dec?.intent.note === "groceries" && <BudgetBar category="groceries" onSettled={toEnd} />}
              {m.clarification && (
                <div className="opts" role="group" aria-label={m.clarification.question}>
                  {m.clarification.options.map((o) => (
                    <button key={o.id} type="button" className="opt" disabled={busy || m.id !== lastId} onClick={() => void send(o.label)}>
                      {o.label}
                    </button>
                  ))}
                </div>
              )}
            </Fragment>
          );
        })}
        {busy && (
          <p className="sys" role="status">
            <Icon name="clock" />
            Checking. Nothing has been sent.
          </p>
        )}
        {failed && (
          <p className="sys err" role="alert">
            <Icon name="x" />
            Something went wrong. Nothing was sent.
          </p>
        )}
        <div ref={end} />
      </div>
      {messages.length > 0 && (
        <div className="quick compact" role="group" aria-label="Suggestions">
          {QUICK.map((q) => (
            <button key={q} type="button" disabled={busy} onClick={() => void send(q)}>
              {q}
            </button>
          ))}
        </div>
      )}
      <form className="input" onSubmit={onSubmit}>
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={busy ? "Checking…" : "Type here"}
          aria-label="Message"
          disabled={busy}
          autoComplete="off"
          maxLength={500}
        />
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,application/pdf"
          hidden
          onChange={(e) => {
            const picked = e.target.files?.[0];
            if (picked) void onFile(picked);
          }}
        />
        <button
          type="button"
          className="attach"
          aria-label="Attach a bill photo or PDF"
          disabled={busy || reading || !sid}
          onClick={() => file.current?.click()}
        >
          <Icon name="bill" />
        </button>
        <button type="submit" className="send" aria-label={busy ? "Sending, please wait" : "Send"} disabled={busy}>
          <Icon name="send" />
        </button>
      </form>
    </section>
  );
}
