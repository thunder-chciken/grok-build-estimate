# Handoff: talk to the app, and it builds the estimate

**Who does what:** Claude wrote this handoff and the starter files. Grok Build builds the prototype in this repository.
**Goal:** find out if this idea is doable. This is a small test, not a product.

## The idea
A remodeling contractor walks through a bathroom and talks. The estimate builds itself on the screen while he talks.

> "Add another item, traditional shower."
> "Add another item, accent wall, forty square feet."
> "Add another item, painting. I'm painting the walls. Three hundred square feet, two coats."

For each item, the app finds it in the price list, fills in the size and price, and updates the total. If something is missing, it asks one short question ("Paint walls: what's your price for the job?") and he answers by voice. He can also do everything by hand.

## Build only this
One page, bathroom remodel only, running on this computer.

1. **A big mic button.** Tap once to start, tap again to stop. It keeps listening between items. Show the words as they are heard.
2. **A typing box** that goes through the same path as the voice, for testing without a mic.
3. **The live estimate.** Lines grouped by the headings in `data/bathroom-items.json`, each with size, unit, price, line total and a remove button. Size and price can be edited by hand. Running total at the bottom.
4. **The question bar.** One question at a time. When there are choices, show them as buttons, and also accept the answer by voice.
5. **Undo** and **Start over**.
6. **A manual "Add item" list,** so the page works with no voice at all.
7. **A label at the top:** "TEST. Prices are made up."

The main user has very poor eyesight: large text, high contrast, big buttons, short plain words. It must work at phone width.

## Do not build
Sign-in, customers, saving to a database, PDF, email, other rooms, contractor fee, tax, or deployment. Keep the list in the browser only.

## Rules that must hold
1. **Never invent a price.** A price comes from the list or from a number he said. `unitPrice: 0` means no price on file, so ask.
2. **Never invent a size.** If he didn't say it, ask.
3. **The AI only suggests; the code decides.** The AI returns commands (add, change, remove, room). `applyCommands()` in `starter/engine.ts` checks them and changes the list.
4. **Not in the list?** Add it as a custom item with a "Not in the Price Book" note, and ask for a price.
5. **Shower packages already include their tile.** If shower tile is added on top of a shower or tub package, show a warning. Don't block it.

## What's in here
| File | What it is |
|---|---|
| `data/bathroom-items.json` | 37 bathroom items in 7 headings. Names and units are real. **Every price is made up.** |
| `starter/types.ts` | Shared types |
| `starter/engine.ts` | Rules: applies commands, spoken numbers to digits, picks the next question |
| `starter/match.ts` | Turns a sentence into commands with no AI and no key |
| `starter/listen.ts` | Microphone: `dictate()` uses the browser's speech-to-text, `record()` cuts audio clips for an AI transcriber |
| `starter/grok-route.example.ts` | Example server code for Grok speech-to-text and understanding. **Never run with a real key** |
| `starter/check.ts` | Runs ten sample conversations: `node --experimental-strip-types starter/check.ts` (Node 22+) |

Use the starter files, change them, or replace them. The rules above matter more than the code. Any framework is fine; the app this may join later uses Next.js, React, TypeScript and Tailwind.

## Order of work
1. **Make it work with no key:** `dictate()` for hearing and `match.ts` for understanding. Chrome or Edge on `localhost` is enough.
2. **Then add Grok as an option.** Read `XAI_API_KEY` on the server from `.env.local`. If there's no key, or Grok fails, fall back to step 1. Check the current xAI docs first, because the example's addresses and model name came from docs and were not tested.
3. Show on the page which one is in use, so the two can be compared.

## Known weak spots in the starter
- **Answering a "which one?" question can add a second line.** "Add another item, tile", then "natural stone", leaves the tile question open and adds a separate stone line. It should answer the question.
- **"Tile, 12 by 24, 60 square feet" asks which tile** and shows seven choices. It should pick "Tile install, 12x24 or smaller".
- `listen.ts` has never been tried with a real microphone.
- Shower packages plus tile (rule 5) is not in the starter.

## Done when
Say or type this, and the list comes out right:

1. "Master bath. Add another item, traditional shower."
2. "Add another item, accent wall, forty square feet."
3. "Add another item, vanity cabinet, six feet." then "Add two vanity sinks."
4. "Add four recessed lights."
5. "Add a new exhaust fan." It asks the price. "Three hundred fifty dollars."
6. "Add another item, painting. Paint the walls, three hundred square feet, two coats." It asks the price. "Nine hundred dollars."
7. "Change the accent wall to fifty-five."
8. "Add a medium dumpster." then "Take that off."
9. "Add another item, tile." It asks which one. "Natural stone." It asks the size. "Eighty square feet." One line, not two.

Finish with a short `RESULTS.md` in plain words: how to start it, which of the nine worked by typing, which worked by real voice, what failed, and your honest answer to "is this doable?" Don't mark voice as working unless it was tried with a real microphone.

## This repository is public
Anyone can read it. Never commit API keys, `.env` files, real prices, or names and details of real people or customers.
