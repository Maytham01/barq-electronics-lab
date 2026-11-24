/**
 * BARQ Reactive State Store (CONTRACT §7)
 * Holds global application UI & simulation state with key-level subscriptions.
 */

export function defaultState() {
  return {
    selection: [],
    view: { x: -24, y: -14, zoom: 1 },
    sim: { status: 'idle', t: 0, speed: 1 },
    lang: 'en',
    theme: 'night',
    symbols: 'iec',
    panels: {
      palette: true,
      inspector: true,
      deck: true,
      river: true,
      labs: false,
    },
    tool: 'select',
  };
}

/**
 * Create an isolated store instance.
 * @param {Record<string, any>} [initial]
 */
export function createStore(initial = {}) {
  const state = {
    ...defaultState(),
    ...initial,
    panels: {
      ...defaultState().panels,
      ...(initial.panels || {}),
    },
  };

  /** @type {Map<string, Set<Function>>} */
  const subs = new Map();

  function get(key) {
    return state[key];
  }

  function set(key, value) {
    if (typeof key !== 'string' || !key) {
      throw new TypeError('store.set: key must be a non-empty string');
    }
    const prev = state[key];
    const next = typeof value === 'function' ? value(prev) : value;
    if (Object.is(prev, next)) return next;

    state[key] = next;
    const setForKey = subs.get(key);
    if (setForKey && setForKey.size > 0) {
      for (const fn of [...setForKey]) {
        try {
          fn(next, prev, key);
        } catch (err) {
          console.error(`[store] subscriber error on "${key}":`, err);
        }
      }
    }
    return next;
  }

  /**
   * Merge a partial object into an object-valued key (e.g., panels, view, sim).
   * @param {string} key
   * @param {Record<string, any>} patch
   */
  function patch(key, patchObj) {
    const prev = state[key];
    if (prev && typeof prev === 'object' && !Array.isArray(prev)) {
      return set(key, { ...prev, ...patchObj });
    }
    return set(key, patchObj);
  }

  /**
   * Subscribe to changes on a key.
   * @param {string} key
   * @param {(next: any, prev: any, key: string) => void} fn
   * @param {{ immediate?: boolean }} [opts]
   * @returns {() => void} unsubscribe
   */
  function sub(key, fn, opts = {}) {
    if (typeof key !== 'string' || !key) {
      throw new TypeError('store.sub: key must be a non-empty string');
    }
    if (typeof fn !== 'function') {
      throw new TypeError('store.sub: subscriber must be a function');
    }
    let setForKey = subs.get(key);
    if (!setForKey) {
      setForKey = new Set();
      subs.set(key, setForKey);
    }
    setForKey.add(fn);

    if (opts.immediate) {
      try {
        fn(state[key], undefined, key);
      } catch (err) {
        console.error(`[store] immediate subscriber error on "${key}":`, err);
      }
    }

    let active = true;
    return function off() {
      if (!active) return;
      active = false;
      const cur = subs.get(key);
      if (cur) {
        cur.delete(fn);
        if (cur.size === 0) subs.delete(key);
      }
    };
  }

  function snapshot() {
    return { ...state };
  }

  return { get, set, patch, sub, snapshot };
}

export const store = createStore();
