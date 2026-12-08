import { ATTENDEE_DONORS, TEST_DONORS } from "./db";

export const PROFILE_COOKIE = "hd_profile";
export interface TestProfile { number: string; name: string; birth: string }

const out = (t: { number: string; first: string; last: string; birth: string }): TestProfile =>
  ({ number: t.number, name: `${t.first} ${t.last}`, birth: t.birth.split("-").reverse().join(".") });

/** The synthetic donor assigned to this attendee browser. */
export function attendeeProfile(cookieValue: string | undefined): TestProfile {
  const i = Number(cookieValue);
  return out(ATTENDEE_DONORS[Number.isInteger(i) && i >= 0 && i < ATTENDEE_DONORS.length ? i : 0]!);
}
export const presenterProfiles = (): TestProfile[] => TEST_DONORS.map(out);
export const allAttendeeProfiles = (): TestProfile[] => ATTENDEE_DONORS.map(out);
