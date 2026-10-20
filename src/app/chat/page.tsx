"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Full-screen chat only exists on narrow layouts (the shell shows the chat slot and hides <main> there).
 * On desktop the chat is always the left column, so this route has nothing to show: send it to /.
 */
export default function ChatPage() {
  const router = useRouter();
  useEffect(() => {
    const wide = window.matchMedia("(min-width: 900px)");
    const go = () => wide.matches && router.replace("/");
    go();
    wide.addEventListener("change", go);
    return () => wide.removeEventListener("change", go);
  }, [router]);
  return (
    <header className="chat-page-h">
      <h1>Chat</h1>
    </header>
  );
}
