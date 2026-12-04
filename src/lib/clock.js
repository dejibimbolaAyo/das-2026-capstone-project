function toValidDate(value) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new TypeError('Clock time must be a valid date.');
  }

  return date;
}

export const systemClock = Object.freeze({
  now: () => new Date(),
});

export function createClock(initialTime = new Date()) {
  let currentTime = toValidDate(initialTime);

  return {
    now() {
      return new Date(currentTime);
    },

    set(value) {
      currentTime = toValidDate(value);
    },

    advance(milliseconds) {
      if (!Number.isFinite(milliseconds)) {
        throw new TypeError('Advance amount must be a finite number.');
      }

      currentTime = new Date(currentTime.getTime() + milliseconds);
    },
  };
}
