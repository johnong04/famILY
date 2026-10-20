import { expect, test } from "vitest";
import { formatRM } from "@/lib/format";

test("smoke", () => {
  expect(1 + 1).toBe(2);
});

test("formatRM splits integer sen into bright int and dim decimals", () => {
  expect(formatRM(14200)).toEqual({ int: "RM142", dec: ".00" });
  expect(formatRM(482000)).toEqual({ int: "RM4,820", dec: ".00" });
  expect(formatRM(18420)).toEqual({ int: "RM184", dec: ".20" });
  expect(formatRM(5)).toEqual({ int: "RM0", dec: ".05" });
});
