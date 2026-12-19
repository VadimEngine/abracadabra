import { useState, useEffect } from 'react';

// localStorage can throw — on read if the stored value is corrupt, on write
// in private browsing or when the quota is full. Neither should take the app
// down, so both directions fail soft.
export function lsGet(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

export function lsSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable — the setting just won't persist */
  }
}

// useState that loads its initial value from localStorage and writes every
// change back. `initial` may be a value or a function of the stored value
// (undefined when nothing is stored), for state that needs validating.
export function usePersistedState(key, initial) {
  const [value, setValue] = useState(() =>
    typeof initial === 'function' ? initial(lsGet(key, undefined)) : lsGet(key, initial)
  );
  useEffect(() => { lsSet(key, value); }, [key, value]);
  return [value, setValue];
}
