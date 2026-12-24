# Meet Room Stage Implementation

## Implemented

- Refreshed meeting stage layout matching the Figma design using Tailwind CSS in `MeetMain.jsx` and styling in `ParticipantTile.jsx`.
- Participant grid (`lib/tileLayout.js`): picks the number of columns that gives everyone the largest tile, with tiles kept between 4:3 and 16:9 (down to 3:4 on a phone). A last row that is not full is centered. When tiles would be too small to read, the grid scrolls instead.
- `MeetMain.jsx` measures the grid through a callback ref: the grid is unmounted while someone presents or in speaker view, and must be measured again when it comes back.
- `ParticipantTile.jsx` sizes its avatar and labels from the tile itself (container query units). Name at the top left, language at the top right (bottom left on a narrow tile), raised hand and muted mic at the bottom right.
- Captions float over the bottom of the tiles, small or bigger, in full screen or not; the tiles keep their size and place.
- Re-architected `MeetControls.jsx` into three equal-width sections:
  1. Left section: Meeting ID with copy icon, truncating long UUIDs/identifiers with ellipsis (`...`) responsive to available space (`max-w-[55px]` on small mobile up to full length on desktop), with fallback clipboard copying (`document.execCommand`) for non-HTTPS/insecure contexts.
  2. Center section: Frosted-glass dock container powered by `GlassSurface` (`backgroundOpacity={0.16}`, `blur={14}`, `brightness={45}`) housing three grouped components with adaptive scaling and harmonized height (`h-9 sm:h-12 md:h-[52px]`):
     - Left pill (`bg-[#444446]/90`): Microphone, camera, and translation language buttons.
     - Center pill (`bg-[#444446]/90`): Screen share and raise hand buttons.
     - Right pill (`bg-[#ea2d24]`): Red end-call capsule button with rotated hangup receiver, sized to match the adjacent pills with proportionate horizontal padding (`px-3.5 sm:px-6 md:px-8`).
  3. Right section: Fullscreen toggle button wrapped in a matching circular `GlassSurface` component aligned consistently on the far right.
  4. Responsive grid: Uses `grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]` uniformly across all viewports so the center dock receives its natural width (`auto`) without being constrained or clipped to a 1/3 column on desktop.
  5. Mobile optimizations: Added iOS safe-area bottom insets (`env(safe-area-inset-bottom)`), dedicated touch target bounds (minimum 28px–32px buttons), centered mobile copy toast, and constrained dropdown menus (`max-h-[50vh]`) to prevent offscreen overflow on small devices.
- Maintained all existing room hooks, LiveKit event handlers, header, control footer, translations, captions, moderation actions, and chat integration without breaking changes.
- Sounds (`lib/roomSounds.js`, played from `useRoom.js`): someone joins, someone leaves, a hand is raised. One sound for several people at once, none while your own connection is coming back.

- Deafen (`lib/meetingOutput.js`): silences everyone and the meeting's own sounds for this person only; the microphone is not touched. Also on the page before joining.
- Devices (`DeviceMenu.jsx`, `hooks/useDeviceList.js`): the arrow beside the mic, camera and sound buttons, or the More sheet on phones, switches device during the meeting (`selectDevice` in `useRoom.js`).

## How to Test

1. `bun test src/lib/tileLayout.test.js`.
2. Join `/meet/:roomCode` with 1, 2, 3, 4 and 5 people: tiles stay camera-shaped and centered.
3. Share a screen, stop, and switch speaker view on and off: the grid comes back with the same columns.
4. Turn captions on and press "Bigger": the tiles keep exactly the same size and place behind the box.
5. Toggle camera, microphone and raised hand, and check a phone-sized window (< 760px).
