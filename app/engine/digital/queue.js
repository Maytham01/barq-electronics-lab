/**
 * Binary min-heap event queue ordered stably by (time, seq).
 * Uses parallel typed arrays to avoid per-event object allocations.
 *
 * Supports O(1) lazy cancellation via per-driver generation counters:
 * events with gen !== 0 are checked against driverGen[targetId] on peek/pop.
 * Events with gen === 0 (e.g. external set or transport delay) are never cancelled.
 */
export class EventQueue {
  /**
   * @param {number} [initialCap=1024]
   */
  constructor(initialCap = 1024) {
    this._cap = Math.max(16, initialCap | 0);
    this._size = 0;
    this._nextSeq = 1;
    this._t = new Float64Array(this._cap);
    this._seq = new Float64Array(this._cap);
    this._kind = new Uint8Array(this._cap);
    this._target = new Int32Array(this._cap);
    this._val = new Uint8Array(this._cap);
    this._gen = new Uint32Array(this._cap);
  }

  get size() {
    return this._size;
  }

  clear() {
    this._size = 0;
    this._nextSeq = 1;
  }

  _grow() {
    const nextCap = this._cap * 2;
    const t = new Float64Array(nextCap);
    const seq = new Float64Array(nextCap);
    const kind = new Uint8Array(nextCap);
    const target = new Int32Array(nextCap);
    const val = new Uint8Array(nextCap);
    const gen = new Uint32Array(nextCap);
    t.set(this._t);
    seq.set(this._seq);
    kind.set(this._kind);
    target.set(this._target);
    val.set(this._val);
    gen.set(this._gen);
    this._t = t;
    this._seq = seq;
    this._kind = kind;
    this._target = target;
    this._val = val;
    this._gen = gen;
    this._cap = nextCap;
  }

  /**
   * Push an event into the min-heap.
   * @param {number} time
   * @param {number} kind Event type tag (0=driver, 1=external set, 2=gate eval/clock)
   * @param {number} target Dense target ID (driverId, signalId, or gateId)
   * @param {number} val Payload value (0..255)
   * @param {number} [gen=0] Generation tag for lazy cancellation (0 = un-cancellable)
   * @returns {number} Sequence number assigned to this event
   */
  push(time, kind, target, val, gen = 0) {
    if (this._size === this._cap) this._grow();
    const seq = this._nextSeq++;
    let i = this._size++;
    const tArr = this._t;
    const sArr = this._seq;
    const kArr = this._kind;
    const trgArr = this._target;
    const vArr = this._val;
    const gArr = this._gen;

    while (i > 0) {
      const p = (i - 1) >>> 1;
      const pt = tArr[p];
      if (pt < time || (pt === time && sArr[p] < seq)) break;
      tArr[i] = pt;
      sArr[i] = sArr[p];
      kArr[i] = kArr[p];
      trgArr[i] = trgArr[p];
      vArr[i] = vArr[p];
      gArr[i] = gArr[p];
      i = p;
    }

    tArr[i] = time;
    sArr[i] = seq;
    kArr[i] = kind;
    trgArr[i] = target;
    vArr[i] = val;
    gArr[i] = gen;
    return seq;
  }

  /**
   * Discard the root element of the heap.
   */
  _popDiscard() {
    const n = --this._size;
    if (n === 0) return;
    const tArr = this._t;
    const sArr = this._seq;
    const kArr = this._kind;
    const trgArr = this._target;
    const vArr = this._val;
    const gArr = this._gen;

    const lt = tArr[n];
    const ls = sArr[n];
    const lk = kArr[n];
    const ltrg = trgArr[n];
    const lv = vArr[n];
    const lg = gArr[n];

    let i = 0;
    const half = n >>> 1;
    while (i < half) {
      let c = (i << 1) + 1;
      let ct = tArr[c];
      let cs = sArr[c];
      const r = c + 1;
      if (r < n) {
        const rt = tArr[r];
        const rs = sArr[r];
        if (rt < ct || (rt === ct && rs < cs)) {
          c = r;
          ct = rt;
          cs = rs;
        }
      }
      if (lt < ct || (lt === ct && ls <= cs)) break;
      tArr[i] = ct;
      sArr[i] = cs;
      kArr[i] = kArr[c];
      trgArr[i] = trgArr[c];
      vArr[i] = vArr[c];
      gArr[i] = gArr[c];
      i = c;
    }

    tArr[i] = lt;
    sArr[i] = ls;
    kArr[i] = lk;
    trgArr[i] = ltrg;
    vArr[i] = lv;
    gArr[i] = lg;
  }

  /**
   * Discard any stale (cancelled) events sitting at the top of the heap.
   * @param {Uint32Array} driverGen
   * @param {Uint32Array} gateGen
   */
  pruneTop(driverGen, gateGen) {
    while (this._size > 0) {
      const gen = this._gen[0];
      if (gen === 0) return;
      const kind = this._kind[0];
      const target = this._target[0];
      if (kind === 0 && gen === driverGen[target]) return;
      if (kind === 2 && gen === gateGen[target]) return;
      this._popDiscard();
    }
  }

  /**
   * Peek the time of the next valid (non-cancelled) event, or Infinity if empty.
   * @param {Uint32Array} driverGen
   * @param {Uint32Array} gateGen
   * @returns {number}
   */
  peekTime(driverGen, gateGen) {
    this.pruneTop(driverGen, gateGen);
    return this._size > 0 ? this._t[0] : Infinity;
  }

  /**
   * Pop the top event into `out` (reusable scratch object to avoid allocations).
   * Caller must ensure queue is non-empty (e.g. via peekTime).
   * @param {{ t: number, seq: number, kind: number, target: number, val: number, gen: number }} out
   */
  popInto(out) {
    if (this._size === 0) return false;
    out.t = this._t[0];
    out.seq = this._seq[0];
    out.kind = this._kind[0];
    out.target = this._target[0];
    out.val = this._val[0];
    out.gen = this._gen[0];
    this._popDiscard();
    return true;
  }
}
