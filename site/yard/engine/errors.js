// Errors the engine raises. Each has a stable `name` so the UI and the tests
// can tell them apart after they cross the Worker boundary.

export class ContextOverflowError extends Error {
  constructor({ total, limit, parts }) {
    super(
      `Context overflow: this request is ${total} tokens, the model's limit is ${limit}. ` +
        `The request was refused and nothing was generated.`,
    );
    this.name = "ContextOverflowError";
    this.total = total;
    this.limit = limit;
    this.parts = parts;
  }
}

export class BadRequestError extends Error {
  constructor(message) {
    super(message);
    this.name = "BadRequestError";
  }
}

export class RunawayLoopError extends Error {
  constructor(max) {
    super(
      `The model was called ${max} times in one run, so the run was stopped. ` +
        `A loop that never ends usually means the model keeps seeing the same messages: ` +
        `check that each reply and each tool result is appended before the next call.`,
    );
    this.name = "RunawayLoopError";
  }
}
