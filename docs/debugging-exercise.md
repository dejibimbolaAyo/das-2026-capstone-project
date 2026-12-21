# Build 8 Debugging Exercise

## 1. Problem encountered

During Build 8 testing, the in-memory waitlist did not always return attendees in the order they joined.

When two waitlist entries had the same creation timestamp, the repository sorted them using their randomly generated IDs. This meant an attendee who joined later could receive an offer before an earlier attendee.

This violated S12, which requires waitlist offers to follow FIFO (First In, First Out) order.

## 2. How the problem was identified

I tested the waitlist service with multiple attendees joining the same sold-out ticket tier.

The test exposed that entries with identical timestamps could be returned in an unexpected order.

I inspected the in-memory repository method responsible for listing waiting entries:

`listWaitingEntriesForTier`

The sorting logic used the generated ID as a tie-breaker. Since IDs are random, they cannot reliably represent the order in which attendees joined.

## 3. Root cause

The repository treated random IDs as an ordering mechanism.

Two attendees could have the same `createdAt` timestamp, and comparing their random IDs could reverse their actual joining order.

The problem was not in the waitlist service's offer-selection logic. It was in the order returned by the repository.

## 4. Correction applied

The in-memory repository was changed to preserve the insertion order of its Map collection.

Instead of sorting entries by random IDs when timestamps matched, the repository now filters the waiting entries and returns them in their existing insertion order.

The SQLite repository uses its database ordering to preserve creation order.

The waitlist service continues to offer seats to the first waiting entry returned by the repository.

## 5. Verification

After the correction:

- Waitlist service tests passed.
- SQLite repository tests passed.
- The full automated test suite passed.
- Browser testing confirmed that ATTENDEE 4 received the first offer.
- After ATTENDEE 4's offer expired, the released seat was offered to the original attendee.
- The original attendee successfully accepted the next offer and completed payment.

The final full test run reported 238 tests passed and 0 failed.

## 6. Lessons learned

- Random identifiers should not be used to determine FIFO order.
- Repository ordering is important when business rules depend on sequence.
- Tests should include entries with identical timestamps.
- A successful unit test should be followed by integration and browser testing.
- Timed offers must release held seats safely before the next attendee receives an offer.

## 7. Conclusion

The FIFO ordering issue was identified, corrected and verified through automated tests and manual browser testing. The corrected implementation follows the required waitlist order and supports the timed offer handover described in S12.
