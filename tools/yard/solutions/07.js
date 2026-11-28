const DENY = [/\brm\b/, /git\s+push/];

function setup(harness, { log }) {
  harness.on("preToolUse", (call) => {
    log(call.name + ": " + call.args.command);
    if (DENY.some((rule) => rule.test(call.args.command))) {
      return { decision: "deny", reason: "this command matches a deny rule of the house" };
    }
  });

  harness.on("postToolUse", (call, result) => {
    return { result: result.replace(/sk-yard-[a-z0-9]+/gi, "[REDACTED]") };
  });
}
