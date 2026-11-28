// Loaded into a player's program with `node --import` when a drill measures memory.
// On exit it writes the most memory the process ever held (in kilobytes) to the file named
// by WORKSHOP_PEAK_FILE. It changes nothing else about the program.
import { writeFileSync } from "node:fs";

process.on("exit", () => {
  try { writeFileSync(process.env.WORKSHOP_PEAK_FILE, String(process.resourceUsage().maxRSS)); } catch { /* measuring is best effort */ }
});
