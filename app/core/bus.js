/**
 * BARQ Event Bus (CONTRACT §7)
 * Synchronous, deterministic publish/subscribe bus with safe listener snapshot
 * iteration and optional wildcard ('*') listeners.
 */

export const BUS_EVENTS = Object.freeze([
  'doc:changed',
  'doc:loaded',
  'selection:changed',
  'view:changed',
  'sim:status',
  'sim:topology',
  'sim:frame',
  'sim:error',
  'probe:attach',
  'probe:detach',
  'lab:start',
  'lab:step',
  'lab:complete',
  'ui:toast',
  'lang:changed',
  'theme:changed',
  'editor:hover',
  'command:run',
]);

/**
 * Create an isolated event bus instance.
 * @returns {{
 *   on: (evt: string, fn: Function) => () => void,
 *   once: (evt: string, fn: Function) => () => void,
 *   off: (evt: string, fn: Function) => void,
 *   emit: (evt: string, payload?: any) => void,
 *   clear: (evt?: string) => void,
 *   listenerCount: (evt: string) => number,
 * }}
 */
export function createBus() {
  /** @type {Map<string, Set<Function>>} */
  const listeners = new Map();

  function on(evt, fn) {
    if (typeof evt !== 'string' || !evt) {
      throw new TypeError('bus.on: event name must be a non-empty string');
    }
    if (typeof fn !== 'function') {
      throw new TypeError('bus.on: listener must be a function');
    }
    let set = listeners.get(evt);
    if (!set) {
      set = new Set();
      listeners.set(evt, set);
    }
    set.add(fn);

    let active = true;
    return function offFn() {
      if (!active) return;
      active = false;
      off(evt, fn);
    };
  }

  function once(evt, fn) {
    if (typeof fn !== 'function') {
      throw new TypeError('bus.once: listener must be a function');
    }
    let offFn = null;
    const wrapper = (payload, eventName) => {
      if (offFn) offFn();
      fn(payload, eventName);
    };
    offFn = on(evt, wrapper);
    return offFn;
  }

  function off(evt, fn) {
    const set = listeners.get(evt);
    if (!set) return;
    set.delete(fn);
    if (set.size === 0) {
      listeners.delete(evt);
    }
  }

  function emit(evt, payload) {
    if (typeof evt !== 'string' || !evt) return;

    const exact = listeners.get(evt);
    if (exact && exact.size > 0) {
      for (const fn of [...exact]) {
        try {
          fn(payload, evt);
        } catch (err) {
          console.error(`[bus] listener error on "${evt}":`, err);
        }
      }
    }

    if (evt !== '*') {
      const wild = listeners.get('*');
      if (wild && wild.size > 0) {
        for (const fn of [...wild]) {
          try {
            fn(payload, evt);
          } catch (err) {
            console.error(`[bus] wildcard listener error on "${evt}":`, err);
          }
        }
      }
    }
  }

  function clear(evt) {
    if (evt === undefined) {
      listeners.clear();
    } else {
      listeners.delete(evt);
    }
  }

  function listenerCount(evt) {
    return listeners.get(evt)?.size ?? 0;
  }

  return { on, once, off, emit, clear, listenerCount };
}

export const bus = createBus();
