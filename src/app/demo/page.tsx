import { cookies } from "next/headers";
import DemoWorkspace from "@/components/demo/DemoWorkspace";
import { readSession, SESSION_COOKIE } from "@/lib/server/auth";
import { ANCHOR_DAY, TEST_DONORS } from "@/lib/server/db";
import { addDays, formatDayShortDe, weekdayDeShort } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function Demo() {
  const role = await readSession((await cookies()).get(SESSION_COOKIE)?.value);
  const mon = addDays(ANCHOR_DAY(), 4), tue = addDays(ANCHOR_DAY(), 5);
  const d = (x: string) => `${weekdayDeShort(x)} ${formatDayShortDe(x)}`;
  return (
    <DemoWorkspace presenter={{
      isAdmin: role === "admin",
      donors: TEST_DONORS.map((t) => ({ number: t.number, name: `${t.first} ${t.last}`, birth: t.birth.split("-").reverse().join(".") })),
      fixtures: [
        { label: `${d(mon)} · Markt · Plasma ab 16 Uhr`, value: "ausgebucht" },
        { label: `${d(mon)} · Gohlis Arkaden`, value: "16:30 frei" },
        { label: `${d(mon)} · Connewitz`, value: "17:15 frei" },
        { label: `${d(tue)} · Markt`, value: "14:15 frei" },
      ],
    }} />
  );
}
