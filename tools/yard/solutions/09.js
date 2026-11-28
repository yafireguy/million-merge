async function solve({ model, runTests, task, maxAttempts }) {
  const messages = [
    { role: "system", content: "You write small, correct JavaScript functions. Reply with code only." },
    { role: "user", content: task },
  ];

  let draft = "";
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const reply = await model.complete({ messages });
    draft = reply.content;

    const report = await runTests(draft);
    if (report.passed) return draft;

    messages.push({ role: "assistant", content: draft });
    messages.push({
      role: "user",
      content: "These tests failed:\n" + JSON.stringify(report.failures, null, 2) + "\nFix the function and reply with the full code.",
    });
  }
  return draft;
}
