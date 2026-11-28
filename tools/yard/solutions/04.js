const READ_ONLY = ["ls", "cat", "pwd"];

function checkPermission(command) {
  const program = command.trim().split(/\s+/)[0];
  if (program === "rm") return "deny";
  if (READ_ONLY.includes(program)) return "allow";
  return "ask";
}

async function agent({ model, tools, shell, askUser, task }) {
  const messages = [
    { role: "system", content: "You are a coding agent working in /project. Use the shell tool to act." },
    { role: "user", content: task },
  ];

  while (true) {
    const reply = await model.complete({ messages, tools });
    if (reply.type === "text") return reply.content;

    const command = reply.args.command;
    const decision = checkPermission(command);

    let result;
    if (decision === "allow") {
      result = await shell(command);
    } else if (decision === "ask" && (await askUser("Run this command? " + command))) {
      result = await shell(command);
    } else {
      result = 'Permission denied: "' + command + '" was not run.';
    }

    messages.push({ role: "assistant", content: "", toolCall: { id: reply.id, name: reply.name, args: reply.args } });
    messages.push({ role: "tool", toolCallId: reply.id, content: result });
  }
}
