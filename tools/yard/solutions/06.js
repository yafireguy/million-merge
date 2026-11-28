function compact(messages, { limit, countTokens }) {
  if (countTokens(messages) < limit * 0.6) return messages;

  const cutoff = messages.length - 4;
  return messages.map((m, i) => {
    if (m.role === "tool" && i < cutoff && !m.pinned) {
      return { ...m, content: "[old tool output removed]" };
    }
    return m;
  });
}
