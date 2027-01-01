# Results: talk to the app, and it builds the estimate

Grok built the page, the matcher fixes and the first checks. Its run stalled on the last step, so Claude finished it: four more fixes, more checks, and this file.

## Start it
1. `npm install`
2. `npm run build`, then `npm start`
3. Open http://localhost:3210 in Chrome or Edge

`npm run check` runs every automated check.

## The nine "Done when" steps
| | By typing | By real voice |
|---|---|---|
| 1 to 9 | All nine work | **Not tried yet.** Needs a person and a microphone |

52 automated checks pass: the nine steps, the tile fixes, the shower tile warning, and all 37 items by name.

## Fixed after the first build
- "Large tile" picked the small tile.
- "24 by 48" tile wasn't recognized.
- "Tile the floor" also added heated floors.
- Two quick sentences could overwrite each other. They now go one at a time.
- The question now shows right under the mic button, not below the typing box.

## Not tested
- **The microphone,** on any device.
- **The Grok option.** There is no key, so it has never run. Don't add a key to a public website without a sign-in first: anyone with the link could spend it.

## Is it doable?
The understanding half works for plain sentences, with no AI and no cost. Whether the browser hears a contractor well enough on a noisy job is still the open question.
