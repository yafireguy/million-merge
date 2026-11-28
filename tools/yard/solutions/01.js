async function run({ model }) {
  const messages = [
    { role: "system", content: "Your name is Brick. You guide new builders through the Yard." },
    { role: "user", content: "Hello!" },
  ];
  const reply = await model.complete({ messages });
  return reply.content;
}
