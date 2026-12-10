
export function createClock(now = () => new Date()) {
  return {
    now() {
      return new Date(now());
    },
  };
}

export const systemClock = createClock();
