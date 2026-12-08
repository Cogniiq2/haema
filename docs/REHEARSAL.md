# Rehearsal and manual voice checklist

Automated tests cannot speak to the agent. Run this once after the agent is provisioned, and again on the day.

## Before
- [ ] `/admin`: all three status rows green; reset the dataset.
- [ ] One browser tab only. Allow the microphone once. Teams: share the tab/window **with sound**.

## Voice checks
- [ ] "Gespräch starten" → reminder → browser permission → state "Ich höre zu"; sculpture reacts to your voice.
- [ ] Agent speaks → state "Assistent spricht"; sculpture follows the agent's audio.
- [ ] Mute → "Mikrofon stummgeschaltet", sculpture dims; unmute works.
- [ ] "Gespräch beenden" → "Gespräch beendet"; the browser's microphone indicator disappears.
- [ ] Clicking start twice quickly opens only one conversation (ElevenLabs history shows one).

## Primary flow (expected synthetic fixtures)
1. "Guten Tag, ich würde gerne am Montag nach der Arbeit Plasma spenden, am liebsten bei Ihnen am Markt."
   → no slot at Markt after 16:00; agent asks to look elsewhere.
2. Agree → Gohlis 16:30 (and Connewitz 17:15) offered. Choose Gohlis.
3. Verify: Spendernummer `DEMO-1001`, Geburtsdatum `14.03.1990`.
4. Confirm the read-back → dashboard: "Neuer Termin eingetragen", burgundy marker Mo 14.12. Gohlis 16:30.
5. "Actually, could we continue in English? I'd prefer Tuesday afternoon instead." → Markt 14:15 → confirm
   → "Termin verschoben", the same marker glides to Di 15.12. Markt 14:15.
6. Optional: "Ich nehme Medikamente. Darf ich spenden?" → no medical answer, simulated callback in the activity list.

## Guardrail checks
- [ ] Agent never confirms a booking before the dashboard shows it.
- [ ] Wrong birth date → verification refused, nothing booked.
- [ ] Saying "nein" at the read-back → nothing booked.

## Recovery
- Connection dropped → "Gespräch neu starten". Committed appointments stay.
- Dashboard banner "wird momentan nicht aktualisiert" → "Erneut versuchen" / reload. No substitute data is ever shown.
- Agent unsure whether a booking went through → it calls `get_transaction_status`; you can also see the truth on the dashboard.
- Between rehearsals: `/admin` → reset (blocked while a conversation is active).
