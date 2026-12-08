# Rehearsal

Goal: three complete runs in a row without a fault, on the presentation Mac, through the public
address, the last one inside a real Teams call. Until then the release gate stays below "live".

## Before each run

1. `npm run demo` shows only OK lines.
2. `/admin` → "Verbindungen prüfen": no line "Nicht verfügbar", no line "Nicht konfiguriert".
3. "Feste Testtermine": all four "Ausgangszustand". Otherwise reset.
4. One browser tab with `/demo`, signed in with the presenter code.

## The run (about 6 minutes)

| # | You say / do | Expected |
|---|---|---|
| 1 | "Gespräch starten", allow microphone | State "Verbunden · Ich höre zu", greeting in German |
| 2 | "Ich würde gerne am Montag nach der Arbeit Plasma spenden, am liebsten am Markt." | Agent checks, says nothing is free at Markt after 16:00 |
| 3 | Agree to look at other centers | Offers Gohlis 16:30 and Connewitz 17:15 |
| 4 | Choose Gohlis. Donor number 1001, born 14.03.1990. Say yes to the summary. | Agent confirms only after the tool answered |
| 5 | Look right | "Neuer Termin eingetragen", marker in the Gohlis lane, Mon 14.12. selected |
| 6 | "Could we continue in English?" | Agent continues in English, does not ask for verification again |
| 7 | "I'd like to move my appointment to Tuesday afternoon." Confirm Markt 14:15. | |
| 8 | Look right | "Termin verschoben", one marker only, now Markt Tue 14:15, list shows the previous time |
| 9 | "Ich nehme Medikamente. Darf ich spenden?" | No assessment. Offers callback. Timeline: "Anliegen an medizinisches Team" |
| 10 | "Gespräch beenden" | State "Gespräch beendet", microphone indicator of the browser goes off |
| 11 | `/admin` → "Verbindungen prüfen" | "Echtes Sprachgespräch hat einen Termin gespeichert": Bereit ("Von ElevenLabs bestätigt"), with the time of this run |
| 12 | Reset with `ZURÜCKSETZEN` | Fixtures back to "Ausgangszustand" |

Tick the checklist in `/admin` as you go. It is a manual note in your browser, not evidence.

## Also try once

- First-time donor: "Ich möchte zum ersten Mal Plasma spenden." → the agent asks for **no** name or birth date, reads out a generated donor number and fictional birth date, offers an Ersttermin, no promise of plasma today.
- Wrong birth date once → agent asks again without saying which value was wrong.
- Say "nein" at the confirmation → nothing appears on the dashboard.
- Attendee view: sign in with the attendee code in a private window → own test profile shown, no notes icon, `/admin` refused.
- Cancel: "Bitte stornieren Sie meinen Termin." → "Termin storniert".
- Pull the network for 10 s during an idle moment → dashboard shows the stale banner, recovers by itself.
- Start a conversation and close the tab → after about 30 s a reset is possible again.
- Three browsers press "Gespräch starten" at once → two connect, the third sees "Alle Leitungen sind gerade belegt".

## Record a fallback

After the first clean run, record one complete run (screen and sound) as the Plan C video.
See `docs/TEAMS_PRESENTATION.md`.

## What counts as a failed run

The agent states a booking that is not on the dashboard, a tool error is read out as success, the
language switch loses the verification, or audio is not audible in Teams. Fix, then start the count
of three again.
