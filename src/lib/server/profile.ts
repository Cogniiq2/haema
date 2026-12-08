import { ATTENDEE_DONORS, TEST_DONORS } from "./db";

export interface TestProfile { number: string; name: string; birth: string }

const out = (t: { number: string; first: string; last: string; birth: string }): TestProfile =>
  ({ number: t.number, name: `${t.first} ${t.last}`, birth: t.birth.split("-").reverse().join(".") });

/** The synthetic donor assigned to this attendee browser (index from the
 *  signed profile cookie), or null if no valid assignment exists. */
export function attendeeProfile(index: number | null): TestProfile | null {
  return index !== null && index >= 0 && index < ATTENDEE_DONORS.length ? out(ATTENDEE_DONORS[index]!) : null;
}
export const presenterProfiles = (): TestProfile[] => TEST_DONORS.map(out);
export const allAttendeeProfiles = (): TestProfile[] => ATTENDEE_DONORS.map(out);
