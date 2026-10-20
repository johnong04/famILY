"use client";

import { useEffect, useRef, useState } from "react";

/** Eases an integer toward `target` over ~600ms. Reduced motion: jumps straight there. */
export function useCountUp(target: number) {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = from.current;
    if (start === target) return;
    const dur = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 600;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, dur ? (now - t0) / dur : 1);
      const cur = Math.round(start + (target - start) * (1 - Math.pow(1 - p, 3)));
      from.current = cur;
      setV(cur);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return v;
}
