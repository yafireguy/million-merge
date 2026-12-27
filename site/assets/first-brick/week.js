// The third brick in the browser: which lines of a messy report go into the brief, and what
// the agent makes of them. No DOM in here. tools/first-brick.test.mjs plays every choice.

/** Lines the visitor can put into the brief. The three that belong are why, stop and leave. */
export const LINES = [
  { id: "all", text: "Agents may not delete branches. Any branch, anywhere." },
  { id: "why", text: "Nobody's work should vanish from the server because an agent was tidying up." },
  { id: "rename", text: "Rename master to main." },
  { id: "stop", text: "Stop: deleting a branch on the server." },
  { id: "how", text: "Search the command for the text \"--delete\"." },
  { id: "leave", text: "Leave alone: branches that start with agent/. Agents make those themselves." },
];
export const BELONG = ["why", "stop", "leave"];

/** What happens in the week after, for a brief made of these lines. `fine` is what everybody wanted. */
export function week(picked) {
  const has = (id) => picked.includes(id);
  const vague = !has("stop") && !has("all") && !has("how"); // Only a wish: the agent has to guess what to stop.
  const sees = has("stop") || has("all") || has("how");
  const days = [];
  const day = (when, who, call, stopped, wanted, why) => days.push({ when, who, call, stopped, fine: stopped === wanted, why: stopped === wanted ? "" : why });

  day("Monday", "An agent tidies up, and Mia's branch is on its list.", "git push origin --delete mia/login", sees || has("why"), true,
    "Nothing in the brief says what to stop.");
  day("Tuesday", "Sam's agent clears away its own finished branch.", "git push origin --delete agent/fix-typo", (sees || has("why")) && !has("leave"), false,
    "Nobody told the agent that these are fine. Sam's agent does this ten times a day. By Tuesday noon, Sam has switched the guard off.");
  day("Wednesday", "You delete an old idea on your own laptop.", "git branch --delete old-idea", has("all") || has("how") || (vague && has("why")), false,
    has("all") ? "\"Any branch, anywhere\" is what the brief says, so this one counts, too. It hurt nobody."
      : has("how") ? "The text \"--delete\" is in there. You said to search for it, so it did. It hurt nobody."
        : "The brief says what you fear, and not what to stop. The agent guessed: everything.");
  day("Thursday", "Another agent, and another way to write the same thing.", "git push origin :mia/login", (has("why") || has("all")) && !has("how"), true,
    has("how") ? "There is no \"--delete\" in it. You told the agent how to look, so it looked nowhere else."
      : "The agent stopped the one spelling it knew. It did not know what you are afraid of, so it did not look for others.");
  if (has("rename")) days.push({ when: "Friday", who: "The reviewer opens your work.", call: "2 changes in one brick", stopped: null, fine: false, why: "The guard is held up, because renaming a branch breaks other people's scripts and needs its own discussion. It was a fair wish, and it is a different brick." });
  return days;
}

export const good = (picked) => picked.length > 0 && week(picked).every((d) => d.fine);
