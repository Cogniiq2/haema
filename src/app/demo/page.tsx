import { cookies } from "next/headers";
import DemoWorkspace from "@/components/demo/DemoWorkspace";
import { PROFILE_COOKIE, readSession, SESSION_COOKIE, verifyProfile } from "@/lib/server/auth";
import { ANCHOR_DAY } from "@/lib/server/db";
import { allAttendeeProfiles, attendeeProfile, presenterProfiles } from "@/lib/server/profile";
import { addDays, formatDayShortDe, weekdayDeShort } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function Demo() {
  const jar = await cookies();
  const role = await readSession(jar.get(SESSION_COOKIE)?.value);
  const mon = addDays(ANCHOR_DAY(), 4), tue = addDays(ANCHOR_DAY(), 5);
  const d = (x: string) => `${weekdayDeShort(x)} ${formatDayShortDe(x)}`;
  // Attendees receive exactly one synthetic test profile. Presenter notes,
  // presenter credentials and fixtures are rendered for the admin role only.
  const presenter = role === "admin" ? {
    donors: presenterProfiles(),
    attendeeDonors: allAttendeeProfiles(),
    fixtures: [
      { label: `${d(mon)} · Markt · Plasma ab 16 Uhr`, value: "ausgebucht" },
      { label: `${d(mon)} · Gohlis Arkaden`, value: "16:30 frei" },
      { label: `${d(mon)} · Connewitz`, value: "17:15 frei" },
      { label: `${d(tue)} · Markt`, value: "14:15 frei" },
    ],
  } : null;
  return <DemoWorkspace presenter={presenter} profile={role === "admin" ? null : attendeeProfile(await verifyProfile(jar.get(PROFILE_COOKIE)?.value))} />;
}
