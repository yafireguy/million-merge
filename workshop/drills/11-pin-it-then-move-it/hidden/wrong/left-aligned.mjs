// The report that `logbook report` prints: one line for each agent in a log.

export function formatReport(entries) {
  let out = "";
  let names = [];
  let calls = [];
  let denied = [];
  let total = 0;
  let i;
  let j;
  let k;
  let s;
  for (i = 0; i < entries.length; i++) {
    k = -1;
    for (j = 0; j < names.length; j++) {
      if (names[j] === entries[i].agent) {
        k = j;
      }
    }
    if (k === -1) {
      names.push(entries[i].agent);
      calls.push(0);
      denied.push(0);
      k = names.length - 1;
    }
    calls[k] = calls[k] + 1;
    if (!entries[i].allowed) {
      denied[k] = denied[k] + 1;
    }
    total = total + 1;
  }
  if (total === 0) {
    return "no calls\n";
  }
  for (i = 0; i < names.length; i++) {
    for (j = 0; j < names.length - 1 - i; j++) {
      if (denied[j] < denied[j + 1] || (denied[j] === denied[j + 1] && names[j] > names[j + 1])) {
        s = names[j];
        names[j] = names[j + 1];
        names[j + 1] = s;
        s = calls[j];
        calls[j] = calls[j + 1];
        calls[j + 1] = s;
        s = denied[j];
        denied[j] = denied[j + 1];
        denied[j + 1] = s;
      }
    }
  }
  out = out + "agent       " + "  calls" + " denied" + "      %" + "\n";
  for (i = 0; i < names.length; i++) {
    s = names[i];
    if (s.length > 12) {
      s = s.substring(0, 11) + "~";
    }
    while (s.length < 12) {
      s = s + " ";
    }
    out = out + s;
    s = "" + calls[i];
    // The number starts its column and the spaces follow it.
    while (s.length < 7) {
      s = s + " ";
    }
    out = out + s;
    s = "" + denied[i];
    // The number starts its column and the spaces follow it.
    while (s.length < 7) {
      s = s + " ";
    }
    out = out + s;
    s = "" + Math.floor((denied[i] * 100) / calls[i]);
    // The number starts its column and the spaces follow it.
    while (s.length < 7) {
      s = s + " ";
    }
    out = out + s + "\n";
  }
  if (total === 1) {
    out = out + "1 call\n";
  } else {
    out = out + total + " calls\n";
  }
  return out;
}
