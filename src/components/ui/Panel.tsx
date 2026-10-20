import type { ReactNode } from "react";

/**
 * Surface for a region. `focal` is the one object per view that gets the stronger border and padding;
 * everything else stays a quiet panel (DESIGN.md B rules: recede by contrast, not size).
 */
export function Panel({
  title,
  meta,
  focal,
  className,
  children,
}: {
  title?: string;
  meta?: ReactNode;
  focal?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`pnl${focal ? " focal" : ""}${className ? ` ${className}` : ""}`}>
      {title && (
        <h2>
          {title}
          {meta != null && <span>{meta}</span>}
        </h2>
      )}
      {children}
    </section>
  );
}
