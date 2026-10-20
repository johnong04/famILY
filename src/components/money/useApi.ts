"use client";

import { useEffect, useState } from "react";

type S<T> = { url: string; data?: T; err?: boolean };

/** GET a JSON endpoint. Keeps old data on a failed poll; `retry` re-fetches after an error. */
export function useApi<T>(url: string, pollMs?: number) {
  const [s, setS] = useState<S<T>>({ url: "" });
  const [n, setN] = useState(0);

  useEffect(() => {
    let live = true;
    const go = () =>
      fetch(url)
        .then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error("bad status"))))
        .then((data) => live && setS({ url, data }))
        .catch(() => live && setS((p) => (p.url === url && p.data ? p : { url, err: true })));
    go();
    const t = pollMs ? setInterval(go, pollMs) : undefined;
    return () => {
      live = false;
      if (t) clearInterval(t);
    };
  }, [url, pollMs, n]);

  const cur: S<T> = s.url === url ? s : { url };
  return {
    data: cur.data,
    error: !!cur.err && !cur.data,
    loading: !cur.data && !cur.err,
    retry: () => {
      setS({ url: "" });
      setN((x) => x + 1);
    },
  };
}
