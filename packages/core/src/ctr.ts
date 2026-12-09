const CTR_BY_POSITION = [0.28, 0.15, 0.11, 0.08, 0.07, 0.05, 0.04, 0.03, 0.03, 0.02, 0.01];

// Linear between whole positions: a step at rounding turned 1.49 → 1.51 into "expected CTR halved"
// and flipped change verdicts for no reason.
export const expectedCtr = (pos: number) => {
  if (pos > 20) return 0.005;
  if (pos >= 11) return 0.01;
  const i = Math.max(0, pos - 1);
  const lo = Math.floor(i);
  const a = CTR_BY_POSITION[lo] ?? 0.01;
  const b = CTR_BY_POSITION[lo + 1] ?? a;
  return a + (b - a) * (i - lo);
};
