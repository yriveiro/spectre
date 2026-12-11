export const memo = <T, R>(fn: (arg: T) => R): ((arg: T) => R) => {
  const cache = new Map<string, R>();
  return (arg) => {
    const key = String(arg);
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const value = fn(arg);
    cache.set(key, value);
    return value;
  };
};
