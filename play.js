#!/usr/bin/env node
// `node play` is the whole game. It says where you are and what your next move is.
// This file only makes sure the tools are installed. The game is in tools/play/.

const { existsSync } = require("node:fs");
const { spawnSync } = require("node:child_process");
const { join } = require("node:path");

const [major] = process.versions.node.split(".").map(Number);
if (major < 20) {
  console.error(`This needs Node 20 or newer, and this is Node ${process.versions.node}. Get it from https://nodejs.org`);
  process.exit(1);
}

const tools = join(__dirname, "tools");
if (!existsSync(join(tools, "node_modules", "yaml"))) {
  console.log("Setting up, once. This takes a few seconds.\n");
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const run = spawnSync(npm, ["ci", "--ignore-scripts", "--no-audit", "--no-fund", "--silent"], {
    cwd: tools, stdio: "inherit", shell: process.platform === "win32",
  });
  if (run.status !== 0) {
    console.error('The setup did not finish. Check that you are online, then type "node play" again.');
    process.exit(1);
  }
}

import("./tools/play/cli.mjs").then(({ main }) => main(process.argv.slice(2), __dirname)).then((code) => {
  process.exitCode = code;
});
