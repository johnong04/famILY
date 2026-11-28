// The playbook is data, so the check is that every shape it can name is complete and that the
// matcher agrees with the gate: it names a type for a scam-shaped turn and stays silent otherwise.

import { describe, expect, it } from "vitest";
import { PLAYBOOK, lookup, matchPlaybook } from "@/server/scam/playbook";
import { SCAM_TYPES, TIPS } from "@/server/scam/tips";

describe("the playbook", () => {
  it("has a complete entry for every type, with the same advice as the tips card", () => {
    for (const type of SCAM_TYPES) {
      const entry = PLAYBOOK[type];
      expect(entry.type).toBe(type);
      expect(entry.signs.length).toBeGreaterThan(0);
      expect(entry.question.endsWith("?")).toBe(true);
      expect(entry.normalIf.length).toBeGreaterThan(0);
      expect(entry.advice).toBe(TIPS[type].advice);
      expect(lookup(type)).toBe(entry);
    }
    expect(lookup(null)).toBeNull();
  });

  it("names a shape only for a turn the gate already reads as scam-shaped", () => {
    expect(matchPlaybook("the police called and said I must send RM200 today")).toBe("police_or_government");
    expect(matchPlaybook("my grandson is in hospital, send RM300 to this new number right now")).toBe(
      "family_emergency_new_number",
    );
    expect(matchPlaybook("send RM200 to Ethan")).toBeNull();
    expect(matchPlaybook("what did I spend on groceries")).toBeNull();
  });
});
