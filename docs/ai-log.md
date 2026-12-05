# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 2


### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** I gave the AI agent `docs/build-2.md` and asked how to solve it. I asked for the Build 2 work: a merge sort I could explain, publish and unpublish, search, filter and sort, and tests for every story.
- **What came back:** `src/domain/sorting.js` (a stable merge sort), `publishEvent`, `unpublishEvent` and `listEventSummaries` in `inventory.js`, `src/domain/eventSearch.js` (`filterEvents`, `sortEvents`, `searchEvents`), three test files and an `npm test` script. The AI agent ran all 33 tests, and to check they catch bugs it broke the stability rule on purpose and the stability test failed.
- **What was wrong (or "nothing"):** The code ran, but I found these gaps. `bookTickets` still does not check that an event is published, although S06 says "a published event"; I left it because it would break the Build 1 demo. `userId` is not validated and reference lookup is case-sensitive, both left over from Build 1. My own mistakes while applying it: I first put the tests in `src/tests` instead of `test`, so `git add` failed, and my first commit left out `inventory.js`. I fixed both and committed again.
- **Rules I was unsure about:** `unpublishEvent` was not in the prompt, but S04 needs it, so it was added. Publishing an already-published event, or unpublishing a draft, gives `INVALID_STATE`. A date-only `to` means the end of that day in UTC. My three S04 criteria are in `docs/build-2.md`.

