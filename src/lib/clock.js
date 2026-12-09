export function createClock(source = () => new Date()) {
  const nowSource = typeof source === 'function' ? source : source?.now;
  if (typeof nowSource !== 'function') throw new TypeError('A clock needs a now function');

  return {
    now() {
      const value = nowSource();
      return value instanceof Date ? value : new Date(value);
    },
  };
}

export const systemClock = createClock();
