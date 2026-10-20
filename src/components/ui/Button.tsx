import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

type Variant = "pri" | "sec" | "ghost";

/** Pill button. One `pri` (saffron) per screen; Deny is `sec`, Call is `ghost`. 52px high by default. */
export function Button({
  variant = "sec",
  icon,
  className,
  children,
  ...rest
}: { variant?: Variant; icon?: IconName; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`btn ${variant}${className ? ` ${className}` : ""}`} {...rest}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

/** Primary pill with the detached circular arrow (the Approve control). */
export function GoButton({ children, big, ...rest }: { children: ReactNode; big?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <span className={`go${big ? " big" : ""}`}>
      <button type="button" className="btn pri" {...rest}>
        {children}
      </button>
      <span className="c" aria-hidden="true">
        <Icon name="arrow" />
      </span>
    </span>
  );
}

/** Reason code in mono, e.g. HOLD_UNUSUAL_BILL. */
export function Code({ children }: { children: ReactNode }) {
  return <span className="code">{children}</span>;
}
