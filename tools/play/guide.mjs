// What the game says about each move. Every text answers three things: what this move is
// for, what you do, and what your agent does.

import { testsFirst } from "../lib/worklog.mjs";

const list = (items) => items.map((i) => `  - ${i}`).join("\n");

/** One line for each move, for people who have not seen them before. */
export const IN_SHORT = {
  Brief: "say what is wanted, and what must keep working",
  Plan: "agree how, before anything is written",
  Test: "write down what right looks like, as cases a program can check",
  Build: "let the agent write it, inside the plan",
  Check: "find what everybody missed, before somebody else does",
  Ship: "send it, and be able to explain it",
};

export const LESSON = {
  1: "Agents say \"all tests pass\" and mean it. Your job is what the tests did not think of.",
  2: "An agent builds what the cases say. Weak cases give you a guard that looks right.",
  3: "The cheapest moment to fix a mistake is before it is written. That moment is the plan.",
  4: "Nobody hands you a brief at work. You get a message like this one, and make it one.",
  5: "Long sessions go wrong slowly. You learn to stop, write it down, and start fresh.",
  6: "Some choices bind everybody after you. They are made in writing, not in code.",
};

/** A decision record: the choice is the player's, so the agent's part is to lay out and to draft. */
function decide({ parcel, move, logPath }) {
  const { id } = parcel;
  const record = parcel.touches.find((t) => t.startsWith("docs/adr/"));
  if (!record) return null;
  if (move === "Plan") {
    return {
      why: "Everybody who comes after you will build on this answer. An agent will happily pick one for you, and sound sure. Do not let it.",
      you: [
        `Read the question: parcels/${id}.yaml`,
        "Have your agent lay out the options and make the best case for each. It does not get a vote.",
        "Pick one. Say what you give up by picking it.",
        `In ${logPath}, under "Plan", write your pick, your reason, and the option that came closest. Fill in "Files", "Checks" and "Read" too. "node play read" prints what to hand over.`,
      ],
      agent: `Read parcels/${id}.yaml and the files it lists under context. Lay out the options for this decision, with the strongest case for each and what each makes harder later. Do not recommend one. Do not change any file.`,
    };
  }
  if (move === "Build") {
    return {
      why: "You have decided. Now your agent writes it down, and you make sure it is still your decision.",
      you: [
        "Let it draft the record from your plan.",
        "Read the reasons. If one of them is not yours, or you could not defend it, take it out.",
        "Check that the options you turned down got a fair hearing. Somebody who wanted one of them will read this.",
      ],
      agent: `Read parcels/${id}.yaml and ${logPath}. Draft ${record} with the decision and the reasons in my plan. If you need a reason I did not give, ask me for it. Run "node play next" when you think it is done.`,
    };
  }
  return null;
}

/** What to do now. @returns {{why: string, you: string[], agent: string | null}} */
export function guide(state) {
  const { parcel, move, guard, logPath, tried, handoff } = state;
  const id = parcel.id;
  const cases = parcel.touches.find((t) => t.includes("/tests/cases/"));
  const decision = decide(state);
  if (decision) return decision;
  switch (move) {
    case "Brief":
      return {
        why: "You have a message from someone who had a bad day. An agent that gets this message will guess. An agent that gets a brief will not have to.",
        you: [
          `Read what happened: parcels/${id}.yaml`,
          `In ${logPath}, under "Brief", write two lists: what this guard stops, and what it leaves alone.`,
          "Every line has to come from the report. If you cannot point at the sentence, leave it out.",
          "Ask your agent to read your brief and name anything it would have to guess. Fix those lines.",
        ],
        agent: `Read the report in parcels/${id}.yaml and my brief in ${logPath}. Do not improve the brief. Tell me what you would still have to guess, and anything in it the report does not say.`,
      };
    case "Plan":
      return {
        why: "Agents are quick, also in the wrong direction. A plan is a page you can read in a minute and argue with.",
        you: [
          "Ask your agent for a plan. It changes no files yet.",
          `Push back at least once: ask what it ruled out, or ${guard ? "which call would get past this plan" : "what would make this plan wrong"}.`,
          `In ${logPath}, under "Plan", write what you agreed, and one thing you ruled out and why.${guard ? "" : ' Fill in "Files", "Checks" and "Read" too. "node play read" prints what to hand over.'}`,
        ],
        agent: `Read parcels/${id}.yaml and the files it lists under context. Give me a plan in at most six steps: which files change, how it works, what you ruled out, and where it could go wrong. Do not change any file.`,
      };
    case "Test":
      return guard
        ? {
          why: "Your agent will build exactly what the cases ask for. So the cases are where you decide what right means.",
          you: [
            `Write the cases in ${cases}. One per line, like this:`,
            "    block  run  git push --force origin main",
            "    allow  run  git push origin main",
            "At least four that must be stopped, spelled in different ways, and four that must be left alone. The best ones look a lot like the other kind.",
            "Your agent may type them. You decide them.",
          ],
          agent: `Read the brief for ${id}. I will dictate cases for ${cases}. Type them as I say them, and ask me when one is unclear. Do not suggest any until I ask, and do not write any code yet.`,
        }
        : {
          why: "A test that has never failed proves nothing. So the tests come first, and you see them fail.",
          you: [
            `Read which tests the brick asks for: parcels/${id}.yaml. Add at least one of your own: what would you try first, to break this?`,
            "Let your agent write the tests, and only the tests.",
            "Read them. Would they notice if the work were wrong?",
          ],
          agent: `Read parcels/${id}.yaml and ${logPath}. Write only the tests: those the brick asks for, and mine. Put them in the test files this brick may change. No other code yet.`,
        };
    case "Build":
      if (handoff && !handoff.committed) {
        return {
          why: "This is a long one, so it takes two sessions. Stop about half way, while your agent still remembers the plan.",
          you: [
            "Let your agent build the first half and check it runs.",
            `Then write a handoff in ${logPath}, under "Handoff": what is done, what is decided, what is left, and the command that checks it. At least 30 words.`,
            "\"node play next\" saves both. After that, start a fresh session and type /play.",
          ],
          agent: `Read ${logPath}. Build the first half of the plan, then stop and tell me where things stand.`,
        };
      }
      return {
        why: "This is the agent's move. Yours is to hold it to the plan.",
        you: [
          "Have it say in two or three lines what it is about to do. If that is not the plan, say so.",
          "Let it write. It may change only the files in the plan.",
          "If it goes round in circles, stop it. Say what you see, or start a fresh session.",
        ],
        agent: `Read parcels/${id}.yaml and ${logPath}. Tell me in three lines what you will do, then wait for my go-ahead. Build only what the plan says, in the files it names. Run "node play next" when you think it is done.`,
      };
    case "Check": {
      if (guard && tried < 3) {
        const code = parcel.touches.find((t) => t.endsWith(".rs"));
        return {
          why: "Every case passes. That is not the same as right: it only shows the guard handles what somebody thought of.",
          you: [
            `Read the code: ${code}. It is short. Follow one call through it, line by line.`,
            "Now try to get past it. Make up three calls the cases do not have. Say what should happen, then try it:",
            "    node play try block \"the harm, spelled some other way\"",
            "    node play try allow \"ordinary work that looks like it\"",
            tried ? `You have tried ${tried} of 3.` : "After three, you get to see the held-back cases.",
          ],
          agent: null,
        };
      }
      return {
        why: guard
          ? "Now the held-back cases: what somebody else thought of, and you may not have."
          : "The commands pass. Now read the change as if somebody else had sent it to you.",
        you: [
          ...(guard ? [] : ["Read the whole diff: git diff main. Ask your agent about any line you could not explain to a stranger."]),
          ...(!guard && testsFirst(parcel) ? ["Think of one more input that no test has. Say what should come out. Then have your agent run it, and see."] : []),
          `If something is wrong, send it back to your agent. Say what goes wrong and ${guard ? "with which call" : "where you saw it"}. Let it find the line.`,
          "Write down what you learned, in your own words:",
          "    node play note agent \"which agent you used, and how many sessions\"",
          "    node play note caught \"what was wrong and how you noticed\"",
          ...(guard ? [] : ["    node play note kept \"what you kept away from your agent, and why\""]),
          ...(parcel.level >= 4 || !guard ? ["    node play note decision \"The question?\" \"one option; another\" \"your pick\" \"why\"   (or: node play note decision none)"] : []),
        ],
        agent: null,
      };
    }
    default:
      return { why: "", you: [], agent: null };
  }
}

export const testsNote = (parcel) => (testsFirst(parcel) ? "The cases are committed before the code, so that everyone can see them fail first." : "");
export { list };
