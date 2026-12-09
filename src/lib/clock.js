// Code that needs the time asks a clock for it, so tests can pass in a clock
// they control instead of waiting for real time to pass.
export const systemClock = Object.freeze({ now: () => new Date() });
