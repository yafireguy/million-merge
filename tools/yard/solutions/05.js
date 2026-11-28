function buildSystemPrompt({ fs, cwd }) {
  const rules = fs.read("AGENTS.md");
  return `You are a coding agent. You are working in ${cwd}.

Project instructions (AGENTS.md):

${rules}`;
}
