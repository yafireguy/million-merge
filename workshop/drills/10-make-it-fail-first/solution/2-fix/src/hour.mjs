// The hours of a log. See docs/hours.md.

/** The hour a call was made in, as a key: calls made in the same hour get the same key. */
export function hourOf(at) {
  // An hour is one hour of one day, so the key holds the date as well: `2026-11-02T09`.
  return at.slice(0, 13);
}

/** How an hour is printed: the hour of `2026-11-02T09:15:04Z` is `2026-11-02T09:00Z`. */
export function hourLabel(at) {
  return `${at.slice(0, 13)}:00Z`;
}
