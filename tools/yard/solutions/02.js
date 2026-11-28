async function agent({ model, tools, runTool, task }) {
  const messages = [
    { role: "system", content: "You are a careful assistant working in /project." },
    { role: "user", content: task },
  ];

  while (true) {
    const reply = await model.complete({ messages, tools });
    if (reply.type === "text") return reply.content;

    const { id, name, args } = reply;
    messages.push({ role: "assistant", content: "", toolCall: { id, name, args } });
    messages.push({ role: "tool", toolCallId: id, content: await runTool(name, args) });
  }
}
