# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.
## Build 1

### Prompt 1: Setup - clone, demo, benchmark
- **What I asked:** I asked how to run the Build 1 demo and benchmark and understand the results.
- **What came back:** The AI showed me the commands and how to double BOOKINGS from 100,000 to 200,000.
- **What was wrong (or "nothing"):** npm run demo failed in my VS Code terminal because PowerShell blocked npm.ps1. I used npm.cmd for both commands. The demo refused a booking when there weren’t enough seats and named Chidi next after Ada cancelled. When I doubled BOOKINGS, Array.find went from 989.79 ms to 1,945.68 ms, and Map.get stayed about the same at 0.60 ms and 0.59 ms.s



## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** I asked AI to finish the missing Build 2 features and tests, including unpublishing events.
- **What came back:** AI added unpublishing, improved date validation, and added tests.
- **What was wrong (or "nothing"):** .The first test run had four failures because the date sort ignored event start times. I asked AI to sort by the full start time and use the title when start times match. I ran the tests again, and they passed.

### Prompt 2:Fix event sorting
- **What I asked:** I asked AI to sort events by their full start time, earliest first, and use the title when start times match.
- **What came back:** AI fixed the date sorting. I ran `npm.cmd test` again, and the tests passed.
- **What was wrong (or "nothing"):** Nothing showed up in the second test run.

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** I asked AI to check my project against the Build 3 checklist
- **What came back:**AI found the architecture diagrams, booking status tests, and /health route already in the project.
- **What was wrong (or "nothing"):** AI made no changes. I started the server and saw {"status":"ok"} in my browser. The tests showed ___ failures.

## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What I asked:** I asked AI to check the Build 4 API and update the examples for Windows PowerShell.
- **What came back:** AI updated the guide to use curl.exe and login tokens.
- **What was wrong (or "nothing"):** he guide initially used the attendee token for organizer commands. That was corrected. I created and published an event, found it in public search, paid for a booking, and cancelled a separate unpaid booking. A second payment attempt returned 409 INVALID_TRANSITION. After cancellation, the event showed 99 seats left.
- **Rules I was unsure about:**I was unsure which sign-in method the API examples should use because the guide showed x-user-id. I checked the app and used Bearer tokens with the correct role. I also adjusted how the commands send JSON so they work in PowerShell.

## Build 5

### Prompt 1: move to SQLite and reproduce the problem (docs/build-5.md)
- **What I asked:** I asked AI to help me check SQLite storage and the last-ticket fix.
- **What came back:** The demo showed 50 successful bookings before the fix. After the fix, one succeeded and 49 got SOLD_OUT.
- **What was wrong (or "nothing"):** AI verified in a temporary copy that the test passed with the fix and failed with the old logic. After restarting the server, I could still see my event with 99 seats left.
- **Rules I was unsure about:** No Build 5 rules were unclear. I wanted to check whether the test would catch the old bug. In a temporary copy, the test failed without the fix because 50 bookings succeeded when only one should have.
### Prompt 2: fix it
- **What I asked:**  I asked AI to check whether the last-ticket test would fail if the overselling fix was removed.
- **What came back:**AI ran the tests in a temporary copy. With the fix, all four tests passed. With the old booking logic, the last-ticket test failed because 50 bookings succeeded instead of one.
- **Why a lock variable or a second check does not work:** The test sends 50 booking requests for one remaining seat. With the SQLite fix, one request succeeds and 49 get SOLD_OUT. When we ran the test with the old check-then-update code, all 50 requests succeeded, so the test failed.That’s what I observed test didn’t try a lock variable or a second check separately.
- **What was wrong (or "nothing"):** Nothing was wrong with the current fix. I was unsure whether the test would catch the old bug, and the temporary check showed that it did.


## Build 6
### Prompt 1: Build 6 browser checks
**What I asked:** I asked AI to help me check the Build 6 website with sample data.
- **What came back:** AI walked me through the sold-out and checkout checks in the browser.
- **What was wrong (or "nothing"):** Nothing went wrong in the checks I ran. The sold-out concert couldn’t be booked. On Abuja Jazz Night, I saw the checkout countdown, got a decline message with the test card, and successfully paid when I retried with the other test card.

## Build7
### Prompt 1: Build 7 login, roles, and booking checks
**What I asked:** I asked AI to help me test organizer and attendee accounts in the browser.
- **What came back:** AI helped me check that my event was published and that the demo attendee could sign in.
- **What was wrong (or "nothing"):** I was still signed in as an organizer when I tried to book. After switching to the attendee account, I booked and paid for a ticket. It appeared as Paid in My tickets. The automated tests reported 0 failures.

# Build 8
Refund: The preview showed ₦15,000, and the cancelled ticket became Refunded.
Waitlist: The second attendee joined the sold-out event, received a timed offer after the first attendee cancelled, and got a Pending booking after accepting.
Tests: The updated suite reported 212 passing tests.

### Build 9
**What I asked:**I asked AI to finish Build 9 and help me test QR ticket check-in.
- **What came back:**The app showed a QR code for my paid ticket and let staff check it in.
- **What was wrong (or "nothing"):**The first check-in worked. Submitting the same ticket again showed “Ticket already in use.” The local tests passed.