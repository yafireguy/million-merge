// The sandbox for player code. The page starts this as a module Worker and
// stops it if a run takes too long, so a bad loop cannot freeze the page.
// Everything it imports is local: no network is needed or used.

import { runLevel } from "./engine/run.js";

self.onmessage = async (event) => {
  const { id, levelId, code } = event.data;
  try {
    const result = await runLevel(levelId, code);
    self.postMessage({ id, ok: true, result });
  } catch (err) {
    self.postMessage({ id, ok: false, message: err && err.message ? String(err.message) : String(err) });
  }
};

self.postMessage({ ready: true });
