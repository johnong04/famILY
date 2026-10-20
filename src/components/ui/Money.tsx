import { formatRM } from "@/lib/format";

/** Integer sen in, integer part bright, decimals dim. Size comes from the parent (className / font-size). */
export function Money({ sen, className }: { sen: number; className?: string }) {
  const { int, dec } = formatRM(sen);
  return (
    <span className={`money${className ? ` ${className}` : ""}`}>
      <b>{int}</b>
      <i>{dec}</i>
    </span>
  );
}
