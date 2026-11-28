// Runs player code in a Web Worker with a hard time limit.

export const TIMEOUT_MS = 4000;
export const TIMEOUT_MESSAGE = "Your code ran too long — is there an infinite loop?";

export function createRunner() {
  let worker = null;
  let failed = null; // why the worker could not start, if it could not
  let pending = null;
  let nextId = 1;

  function spawn() {
    failed = null;
    try {
      worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    } catch (err) {
      worker = null;
      failed = err && err.message ? err.message : String(err);
      return;
    }
    worker.onmessage = (event) => {
      const data = event.data;
      if (!data || data.ready || !pending || data.id !== pending.id) return;
      const job = pending;
      pending = null;
      clearTimeout(job.timer);
      job.resolve(data.ok ? { status: "done", result: data.result } : { status: "crash", message: data.message });
    };
    worker.onerror = (event) => {
      if (event && event.preventDefault) event.preventDefault();
      const message = (event && event.message) || "The code sandbox failed to load.";
      if (pending) {
        const job = pending;
        pending = null;
        clearTimeout(job.timer);
        job.resolve({ status: "crash", message });
      }
      if (worker) worker.terminate();
      worker = null;
      failed = message;
    };
  }

  // Start one early so the first run does not wait for the engine to load.
  spawn();

  function run(levelId, code) {
    if (pending) return Promise.resolve({ status: "busy" });
    if (!worker) spawn();
    if (!worker) {
      return Promise.resolve({
        status: "crash",
        message: `This browser could not start the code sandbox (a module Web Worker). ${failed ?? ""}`.trim(),
      });
    }
    return new Promise((resolve) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        if (!pending || pending.id !== id) return;
        pending = null;
        worker.terminate(); // the only way to stop a loop that never yields
        worker = null;
        spawn();
        resolve({ status: "timeout", message: TIMEOUT_MESSAGE });
      }, TIMEOUT_MS);
      pending = { id, resolve, timer };
      worker.postMessage({ id, levelId, code });
    });
  }

  function dispose() {
    if (pending) clearTimeout(pending.timer);
    pending = null;
    if (worker) worker.terminate();
    worker = null;
  }

  return { run, dispose };
}
