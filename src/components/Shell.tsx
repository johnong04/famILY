"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ChatSlot } from "./ChatSlot";
import { Icon, type IconName } from "./ui/Icon";

const NAV: { href: string; label: string; icon: IconName }[] = [
  { href: "/chat", label: "Chat", icon: "chat" },
  { href: "/", label: "Family", icon: "family" },
  { href: "/money", label: "Money", icon: "money" },
  { href: "/arena", label: "Arena", icon: "arena" },
];

/**
 * The Forensic shell: 76px nav, 392px parent chat slot, fluid main.
 * Under 900px the three stack: only the chat slot shows on /chat, otherwise only main, with a bottom nav.
 */
export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const view = pathname === "/chat" ? "chat" : "main";
  return (
    <div className="app" data-view={view}>
      <nav aria-label="Primary">
        <div className="mk" aria-hidden="true">f</div>
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className={n.href === "/chat" ? "nav-chat" : undefined} aria-current={pathname === n.href ? "page" : undefined} aria-label={n.label} title={n.label}>
            <Icon name={n.icon} />
            <span className="lbl">{n.label}</span>
          </Link>
        ))}
      </nav>
      <ChatSlot />
      <main className="main">{children}</main>
    </div>
  );
}
