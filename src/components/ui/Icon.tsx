// Line icons from the comp sprite. <IconSprite /> is mounted once in the root layout;
// <Icon name="..." /> references it. No icon pack: add a symbol here if a slice needs one.
export type IconName =
  | "chat" | "family" | "arena" | "money" | "phone" | "check" | "pause" | "x"
  | "arrow" | "send" | "plus" | "clock" | "bolt" | "bill";

export function IconSprite() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <symbol id="chat" viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z" /></symbol>
        <symbol id="family" viewBox="0 0 24 24"><circle cx="9" cy="8" r="3" /><path d="M3 19c0-3.3 2.7-6 6-6s6 2.7 6 6" /><circle cx="17" cy="9" r="2.2" /><path d="M16 14c2.8 0 5 2 5 5" /></symbol>
        <symbol id="arena" viewBox="0 0 24 24"><path d="M12 3l8 3v6c0 4.6-3.2 7.6-8 9-4.8-1.4-8-4.4-8-9V6z" /><path d="M9 12l2.2 2.2L15.5 10" /></symbol>
        <symbol id="money" viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.6" /><path d="M6.5 9.5v5M17.5 9.5v5" /></symbol>
        <symbol id="phone" viewBox="0 0 24 24"><path d="M6 4h3l1.5 4-2 1.4a11 11 0 005.1 5.1L15.6 12.5 20 14v3a2 2 0 01-2 2A14 14 0 014 6a2 2 0 012-2z" /></symbol>
        <symbol id="check" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></symbol>
        <symbol id="pause" viewBox="0 0 24 24"><path d="M9 6v12M15 6v12" /></symbol>
        <symbol id="x" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" /></symbol>
        <symbol id="arrow" viewBox="0 0 24 24"><path d="M7 17L17 7M9 7h8v8" /></symbol>
        <symbol id="send" viewBox="0 0 24 24"><path d="M5 12h13M12 6l6 6-6 6" /></symbol>
        <symbol id="plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14" /></symbol>
        <symbol id="clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" /><path d="M12 8v4.5l3 1.5" /></symbol>
        <symbol id="bolt" viewBox="0 0 24 24"><path d="M13 3L5 13.5h6L10 21l8-10.5h-6z" /></symbol>
        <symbol id="bill" viewBox="0 0 24 24"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></symbol>
      </defs>
    </svg>
  );
}

export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg className={`i${className ? ` ${className}` : ""}`} aria-hidden="true" focusable="false">
      <use href={`#${name}`} />
    </svg>
  );
}
