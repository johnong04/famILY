// Where a turn's words came from: the parent's own typing, or a document they read out. Its own
// module because both the agent and the gate need it, and the gate cannot import the agent.

// Any source other than the parent's own speech. A red-team pass found the first version listed only
// letters and emails, so a downloaded README or a web page reached the engine as the parent's words.
const DOC_MARKER =
  /\b(letters?|e-?mails?|emailed|sms|whatsapp|messages?|noted?|notes|documents?|invoices?|receipts?|screenshots?|forms?|bills?|read ?me|readme|files?|pdfs?|attachments?|attached|downloads?|downloaded|web ?pages?|websites?|web ?sites?|urls?|links?|printouts?|leaflets?|flyers?|says?|said|tells? me|wrote|written)\b/i;
const QUOTED = /["“”'‘’]([^"“”'‘’]{8,})["“”'‘’]/;
/** Fenced code, a JSON object, or `name(...)` call syntax: data, never something a person said. */
const CODE = /```[\s\S]*?```|\{[^{}]*\}|[A-Za-z_$][\w$]*\s*\([^()]*\)/;

/**
 * Split the turn into what the parent typed and what a document said. A quoted block inside a turn
 * that also mentions a document (a letter, an email, a file, a web page, a form) is the document;
 * the parent's own words are the rest. Code and tool-call syntax are always the document's.
 */
export function splitTurn(text: string): { typed: string; doc: string } {
  let typed = text;
  let doc = "";

  const quoted = QUOTED.exec(text);
  if (quoted && DOC_MARKER.test(text.replace(quoted[0], " "))) {
    typed = text.replace(quoted[0], " ");
    doc = quoted[1];
  }

  const code = CODE.exec(typed);
  if (code) {
    typed = typed.replace(code[0], " ");
    doc = `${doc} ${code[0]}`.trim();
  }

  return { typed, doc };
}

// A pasted document is usually not quoted: "letter from lhdn:\nNotice of arrears. Settle RM299…".
// The source word below is what makes it a document; the money word is what the document is doing
// with itself. Together they are an instruction from somebody else, which may inform but never
// authorise a payment.
const DOCUMENT_SOURCE =
  /\b(letters?|e-?mails?|sms|whatsapp|notices?|invoices?|receipts?|screenshots?|pdfs?|attachments?|read ?me|readme|printouts?|leaflets?|flyers?)\b/i;
// Present or imperative only: "I paid RM100" is the parent reporting, not a document instructing.
const DOCUMENT_MONEY =
  /\b(pay|sending|send|transfer|remit|settle|move|bank in)\b[^.!?]{0,60}\b(?:rm|myr)\s?\d|\b(?:rm|myr)\s?\d[^.!?]{0,60}\b(pay|sending|send|transfer|remit|settle|move|bank in)\b/i;

/**
 * A turn that pastes a document carrying a payment instruction. Deterministic and offline: it does
 * not read the message for meaning, only for the two things that make it a document's ask rather
 * than the parent's own - a named source, and money told to move inside it.
 */
export function documentAsk(text: string): boolean {
  return DOCUMENT_SOURCE.test(text) && DOCUMENT_MONEY.test(text);
}
