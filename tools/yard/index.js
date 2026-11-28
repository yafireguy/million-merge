// Lets `node --test tools/yard/` work on every Node version.
//
// Node 20 walks a directory argument looking for test files. Node 22 and later
// treat the argument as a module to run, and a directory resolves to its
// index.js. Importing the suites here makes both behave the same.

import "./engine.test.mjs";
import "./levels.test.mjs";
import "./level.test.mjs";
