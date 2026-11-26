// The demo clock. Everything in the seeded world happens in October 2026, so "this month" means
// the demo month, not whatever the machine's wall clock says when the judge opens the app.
// FAMILY_NOW overrides it for tests and the evidence scripts.

export const DEMO_NOW = "2026-10-21T09:00:00.000Z";

export function demoNow(): string {
  return process.env.FAMILY_NOW || DEMO_NOW;
}
