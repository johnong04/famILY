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
