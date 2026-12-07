# Build 8 debugging exercise: date-dependent refund test

## Symptom

The GitHub Actions run failed in the paid-booking cancellation API test. The endpoint returned HTTP 400 instead of HTTP 200. The domain error was `EVENT_STARTED`.

## Reproduction

Run `npm test` after 5 December 2026 with the original API test fixture. The test helper created events with `startsAt: 2026-12-05T17:00:00Z`. Once that date passed, the refund policy correctly refused to refund a booking for an event that had already started.

## Root cause

The test depended on the real wall clock but used a fixed event date in the past. The refund policy was behaving correctly; the test data was stale. This is a common source of flaky or date-dependent tests.

## Correction

The shared API test helper now uses a future event date (5 December 2030). The pure refund-policy tests use an injected fixed `now` value, so their boundary cases remain deterministic.

## Verification

GitHub Actions ran the full Node test suite after the fixture correction: 203 tests passed and 0 failed. Build 8 then added specific checks for 6 days 23 hours and 1 day 23 hours around the refund boundaries.

## Lesson

Tests for time-based business rules should control the clock or choose fixture dates that cannot silently become historical. The production rule should reject a refund after an event starts; the test should not weaken that rule just to pass.
