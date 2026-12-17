export const now = () => new Date();

// Pass a different clock object to services/server wiring in tests.
export const clock = Object.freeze({ now });
