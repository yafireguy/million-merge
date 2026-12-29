// How the game writes on the screen.

/** Break a text into lines. A text that starts with four spaces is a command and stays whole. */
export const wrap = (text, indent = "", hang = indent, width = 88) => {
  if (/^\s{4}/.test(text)) return indent.replace(/\S/g, " ") + text.trimEnd();
  const lines = [];
  let line = indent;
  for (const word of text.split(" ")) {
    if ((line + word).length > width && line.trim()) { lines.push(line.trimEnd()); line = hang; }
    line += `${word} `;
  }
  return [...lines, line.trimEnd()].join("\n");
};

/** Somebody else's words on one line, without anything a terminal would act on. */
export const plain = (text, most = 200) => {
  const line = String(text).replace(/[\p{Cc}\p{Cf}]+/gu, " ").replace(/\s+/g, " ").trim();
  return line.length > most ? `${line.slice(0, most)}...` : line;
};
