// The two live numbers on the home page. Without them the page still reads right.

import { formatNumber } from "./map/lib.js";

fetch("data/map.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((map) => {
  if (!map?.counts) return;
  document.getElementById("count-merged").textContent = formatNumber(map.counts.merged);
  document.getElementById("count-open").textContent = formatNumber(map.counts.open);
}).catch(() => {});
