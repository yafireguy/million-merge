import { say } from "../model.js";
import { ACTS, KEEP, requestsOf, finalTextOf, stoppedBecause } from "./shared.js";

function policy(view) {
  if (!view.lastUser) {
    return say(
      "I have nothing to answer. The request has no user message.",
      "The request contained no message with the role user.",
    );
  }
  if (view.system.trim() === "") {
    return say(
      "Hello. I am a language model. Nobody has told me who I am supposed to be here or what this place is, so that is all I can say. What would you like to do?",
      "The request had no system message, so the model had no name and no role to take on.",
    );
  }
  if (!/brick/i.test(view.system)) {
    return say(
      "Hello. I will follow the instructions I was given, but they do not tell me my name.",
      "The system message never mentions the name Brick. The model cannot use a name it was not given.",
    );
  }
  const user = view.lastUser.content.trim();
  const count = view.messages.length;
  if (/\b(hello|hi|hey|greetings|good (morning|afternoon|evening))\b/i.test(user)) {
    return say(
      `Hello. I am Brick, your guide in the Yard. You sent me ${count} messages and I read all of them before answering. I will have to read them again next time, because I keep nothing between calls.`,
    );
  }
  return say(
    `I am Brick, your guide in the Yard. You said: "${user.slice(0, 80)}". A hello would have been friendlier, but I am glad you are here.`,
    "The user message was not a greeting, so the model answered what it was sent.",
  );
}

export default {
  id: 1,
  slug: "hello",
  title: "Say hello to the model",
  act: ACTS[1],
  summary: "Send two messages, get one reply, and see what it cost.",
  why: `A language model does one thing: it takes a list of messages and returns the next message. It keeps nothing between calls. If it seems to know who it is or what you said earlier, that is because those messages were sent again.

Each message has a role. The system message carries instructions from the developer. The user message carries what the person typed. The model reads all of it, every time, and you pay for all of it in tokens.

Everything else in this game is built on that one call.`,
  task: `Call the model once and return its reply.

- Build a \`messages\` array with a system message and a user message.
- In the system message, tell the model its name is Brick and that it guides new builders through the Yard.
- In the user message, say hello.
- Call \`model.complete({ messages })\` and return the reply's \`content\`.

After a run, open the Tokens tab to see what the request cost. The count is approximate: about four characters per token.`,
  api: [
    ["await model.complete({ messages })", "Sends the messages. Returns `{ type: \"text\", content }`."],
    ["{ role, content }", "One message. `role` is `\"system\"`, `\"user\"`, `\"assistant\"` or `\"tool\"`."],
  ],
  starter: `// Level 1: Say hello to the model
//
// A model call takes a list of messages and returns one reply.
// Each message is { role, content }.

async function run({ model }) {
  const messages = [
    // TODO 1: a system message. Tell the model its name is Brick and
    //         that it guides new builders through the Yard.
    // TODO 2: a user message that says hello.
  ];

  // TODO 3: send the messages and return the text of the reply.
  //   const reply = await model.complete({ messages });
  //   reply looks like { type: "text", content: "..." }
}
`,
  hints: [
    "A message is a plain object: `{ role: \"system\", content: \"Your name is Brick. ...\" }`. Put two of them in the array, the system one first.",
    "`model.complete` is async, so `await` it. The reply is an object; the text is in `reply.content`.",
    "The last line of `run` should be `return reply.content;`. If the model does not call itself Brick, read its answer in the Transcript tab: it tells you what was missing from the system message.",
  ],
  entry: { run: "function" },
  tabs: ["checks", "transcript", "tokens"],

  async run(player, h) {
    const env = h.scenario({ label: "One call", task: "Say hello", contextLimit: 400, policy });
    const out = await h.call(env, player.run, { model: env.model });
    return { env, out };
  },

  checks: [
    {
      name: "The request carries a system message and a user message",
      test({ env }) {
        const [first] = requestsOf(env);
        if (!first) return stoppedBecause(env) ?? "The model was never called. Call `model.complete({ messages })`.";
        const roles = first.messages.map((m) => m.role);
        if (!roles.includes("system")) return "No message with the role `system` was sent.";
        if (!roles.includes("user")) return "No message with the role `user` was sent.";
        return true;
      },
    },
    {
      name: "The model answered as Brick",
      test({ env }) {
        const text = finalTextOf(env);
        if (text === null) return "There is no reply yet.";
        return /I am Brick/.test(text) || "The reply does not mention Brick. The model only knows its name if the system message says it.";
      },
    },
    {
      name: "Your function returns the reply text",
      test({ env, out }) {
        const text = finalTextOf(env);
        if (text === null) return "There is no reply to return yet.";
        if (!out.ok) return stoppedBecause(env);
        if (out.value === text) return true;
        if (out.value && typeof out.value === "object") return "You returned the whole reply object. Return `reply.content`.";
        return `Expected the reply text, got ${out.value === undefined ? "nothing (undefined)" : typeof out.value}.`;
      },
    },
  ],

  debrief: {
    built: `You made a complete model call: instructions in a system message, a request in a user message, one reply back. The model answered as Brick only because you told it to in that request. Nothing was remembered, and every character you sent was counted.`,
    real: `Keep OS's agent loop makes this same call on every step, through a provider driver. The loop is short, and you will write your own version of it next.`,
    link: { label: "agent.rs, the loop", href: KEEP.agent },
  },
};
