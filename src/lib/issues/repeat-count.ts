/** Maps pair repeat totals to badge color bands. */
export type RepeatCountTone = "gray" | "blue" | "yellow" | "red";

export function repeatCountTone(count: number): RepeatCountTone {
  if (count >= 6) return "red";
  if (count >= 4) return "yellow";
  if (count >= 2) return "blue";
  return "gray";
}
