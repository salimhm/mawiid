# Welcome page (before creating or joining a mawiid)

## What it does

- One screen, no scrolling, on phones (upright or on their side) and computers.
- Creating: the title is a field, "Name your mawiid". Left empty, the mawiid is called "<first name>'s mawiid" as before. Enter creates it. Joining: "Ready to join?" and the meeting code.
- The logo's wave sits in the middle (`components/VoiceWave.jsx`). Turning the mic on fills the page with Mawiid blue from behind the wave, lights the logo's red dot, and the five bars move with your voice: a microphone check. The line under it says whether a voice was heard (`lib/voiceWave.js`): "Say hello…", "We hear you…", or after 8 s of silence "We can't hear you yet. Try another microphone."
- Turning the camera on fills the page with your (mirrored) picture; the wave shrinks to a small meter.
- Mic, camera and sound (deafen) are the meeting's own controls (`MeetControls.jsx`), each with its device menu. Picking a speaker plays the join chime on it.
- Brief Anis stays optional, bottom left (bottom on phones).
- While the mawiid is being created, the wave rolls and the button says "Creating…". An error appears under the wave and the button works again.

## Devices

- `hooks/useMediaDevices.js` asks for the mic or camera only when it is turned on, and lets both go when leaving the page: the meeting opens its own.
- A device unplugged meanwhile turns off with a message.
- The meeting gets `{ isMicActive, isCamActive, isDeafened, selectedDevices: { audio, video, speaker } }` as before.

## How to test

1. Create: name the mawiid, turn the mic on, talk. The wave should follow your voice and say "We hear you". Create. The meeting should open with that name (My meetings) and the mic on.
2. Mic on, say nothing for 8 seconds: "We can't hear you yet."
3. Camera on: your picture fills the page. Switch camera and mic in their menus.
4. Block the camera in the browser and turn it on: a message, and joining still works.
5. Join with a code: "Ready to join?" with the code.
6. Deafen, join: the meeting starts silent.
