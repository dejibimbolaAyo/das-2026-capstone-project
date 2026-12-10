// Build 10: code that cares about time asks a clock instead of calling
// `new Date()` itself. The real server uses the system clock. A test uses a fake
// one that it can move, so "seven days before the event" is a line of code, not
// a week of waiting.

export const systemClock = () => new Date();

export function createFakeClock(start = '2026-12-01T09:00:00Z') {
  let time = new Date(start).getTime();
  const clock = () => new Date(time);
  clock.set = (value) => {
    time = new Date(value).getTime();
  };
  clock.advance = (milliseconds) => {
    time += milliseconds;
  };
  return clock;
}

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
