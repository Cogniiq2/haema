# Microsoft Teams: presenting the demonstration

Thursday 10.12.2026, 14:00 to 14:45 CET. Nothing in this document has been tested on the presentation
Mac. Audio sharing in particular must be proven in a real Teams call during rehearsal.

## Setup (30 minutes before)

1. Mac on power, lid open, notifications off, other apps closed.
2. `npm run demo`, then `/admin` → "Verbindungen prüfen", fixtures in "Ausgangszustand".
3. Chrome or Edge, one window, two tabs at most: presentation (`/`) and nothing private. Keep `/admin` in a
   **different window** that you never share.
4. Zoom the browser so that 1280 × 720 content is readable (the layout is verified at 1280 × 720 and up).
5. Wired headset. Loudspeakers would feed attendee voices from Teams into the assistant's microphone.

## Sharing

- Share the **browser window**, not the whole screen.
- Switch on **"Computersound einschließen" / "Include computer sound"** in the share dialog. Without it
  attendees do not hear the assistant. On macOS Teams installs an audio driver the first time; do this
  days before, not in the meeting.
- Keep your Teams microphone on: Teams carries your voice, the browser microphone carries it to the
  assistant. Both use the same headset microphone.
- Use the full-screen control at the bottom right of the presentation. Arrow keys (or Page Up/Down) move between sections.

## Flow

| Minutes | Part |
|---|---|
| 0 to 8 | Opening and concept sections |
| 8 to 20 | Live demonstration by you (steps 1 to 9 in `/admin` or Shift+P in `/demo`) |
| 20 to 32 | Attendees try it themselves, **one at a time** |
| 32 to 45 | Potential, next step, discussion |

## Attendees on their own computers

Send the private link and the attendee code separately (link in the invitation, code in the chat during
the meeting). Each browser gets its own fictional test profile with an existing appointment.

Ask them to:

- use Chrome or Edge and allow the microphone,
- **mute themselves in Teams while they talk to the assistant** and use a headset, otherwise everyone
  hears an echo,
- use only the fictional profile shown on the page.

Recommend one conversation at a time. Three in parallel work technically (the workspace allows 4, the
site admits 3), but the shared dashboard becomes hard to follow and the group cannot hear anyone's
assistant. While one person talks, you share your screen with the dashboard so all see the result.

## Fallback plans

| Plan | Trigger | What you do |
|---|---|---|
| A | Everything works | Live voice by you, then attendees |
| B | Attendee audio or access problems | Only you talk to the assistant. Attendees dictate requests, you speak them. |
| C | Voice is unavailable (ElevenLabs, network, microphone) | Say so plainly. Show the recorded rehearsal run and label it as a recording. Then show the live dashboard and presentation, which do not depend on voice. |

Never present scripted tool calls or the recording as a live conversation.

## If something goes wrong

| Problem | Action |
|---|---|
| "Verbindung unterbrochen" | "Gespräch neu starten". Committed appointments stay. |
| Stuck connecting | It gives up after 20 s by itself, or press "Abbrechen", then start again |
| Attendees hear nothing | Stop sharing, share again with computer sound on |
| Echo | Whoever talks to the assistant mutes Teams and uses a headset |
| Dashboard banner "letzter gesicherter Stand" | Wait, it reconnects. Check Wi-Fi and `data/run/tunnel.log`. |
| "Alle Leitungen belegt" | Another conversation is still open. End it, wait 15 s. |
| Slot of the main scenario already taken | `/admin` → reset between conversations |
| Session expired (12 h) | "Erneut anmelden" |

## After the meeting

`bash scripts/stop.sh`. The public address is offline from that moment. Change both access codes if the
link will be reused.
