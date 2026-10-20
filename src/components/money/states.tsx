import { Button } from "../ui/Button";

/** Hatched placeholder with text, never a bare spinner. */
export function Loading({ label, h = 72 }: { label: string; h?: number }) {
  return (
    <div className="m-load hatch" style={{ minHeight: h }} role="status">
      {label}
    </div>
  );
}

export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="m-err" role="alert">
      <p>Could not load. Try again.</p>
      <Button variant="sec" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

export function Empty({ children }: { children: string }) {
  return <p className="m-empty hatch">{children}</p>;
}
