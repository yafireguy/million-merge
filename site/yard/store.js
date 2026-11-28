// Progress and code, kept in localStorage. Every access is guarded: with
// storage blocked or full, the Yard still works and simply forgets on reload.

const KEY = "million-merge.yard.v1";

function blank() {
  return { done: {}, code: {}, hints: {}, opened: {} };
}

let state = blank();
let persistent = true;

try {
  const raw = window.localStorage.getItem(KEY);
  if (raw) {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") state = { ...blank(), ...parsed };
  }
} catch {
  persistent = false;
}

function save() {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
    persistent = true;
  } catch {
    persistent = false;
  }
}

export const store = {
  get persistent() {
    return persistent;
  },
  isDone: (id) => Boolean(state.done[id]),
  markDone(id) {
    state.done[id] = true;
    save();
  },
  doneCount: () => Object.keys(state.done).filter((k) => state.done[k]).length,

  // A level is open once the one before it is done, or once it has been
  // opened by skipping ahead.
  isOpen: (id) => id === 1 || Boolean(state.done[id - 1]) || Boolean(state.done[id]) || Boolean(state.opened[id]),
  markOpened(id) {
    if (state.opened[id]) return;
    state.opened[id] = true;
    save();
  },

  getCode: (id) => (typeof state.code[id] === "string" ? state.code[id] : null),
  setCode(id, code) {
    state.code[id] = code;
    save();
  },
  clearCode(id) {
    delete state.code[id];
    save();
  },

  getHints: (id) => Number(state.hints[id]) || 0,
  setHints(id, n) {
    state.hints[id] = n;
    save();
  },

  reset() {
    state = blank();
    try {
      window.localStorage.removeItem(KEY);
    } catch {
      persistent = false;
    }
  },
};
