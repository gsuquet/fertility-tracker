/** The drawing of the cycle ring in a 300 × 300 box. */
export const CENTER = 150;
export const INNER = 80;
export const OUTER = 118;

const point = (radius: number, angle: number) =>
  `${(CENTER + radius * Math.cos(angle)).toFixed(1)} ${(CENTER + radius * Math.sin(angle)).toFixed(1)}`;

export const angleOf = (index: number, total: number) =>
  -Math.PI / 2 + (index / total) * 2 * Math.PI;

/** One day of the ring. The gap gets smaller in long cycles. */
export function segment(index: number, total: number, inner = INNER, outer = OUTER, grow = false) {
  const gap = grow ? -(Math.PI / total) * 0.05 : Math.min(0.012, (Math.PI / total) * 0.12);
  const a0 = angleOf(index, total) + gap;
  const a1 = angleOf(index + 1, total) - gap;
  return `M${point(outer, a0)}A${outer} ${outer} 0 0 1 ${point(outer, a1)}L${point(inner, a1)}A${inner} ${inner} 0 0 0 ${point(inner, a0)}Z`;
}

/** The arc of a phase outside the ring, from the first to the last day of the phase. */
export function phaseArc(from: number, to: number, total: number) {
  const a0 = angleOf(from, total) + 0.02;
  const a1 = angleOf(to + 1, total) - 0.02;
  return `M${point(126, a0)}A126 126 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${point(126, a1)}`;
}

/** The place of a phase name: upright at the top, turned over at the bottom so it never reads upside down. */
export function phaseLabel(from: number, to: number, total: number) {
  const mid = (angleOf(from, total) + angleOf(to + 1, total)) / 2;
  const low = Math.sin(mid) > 0.2;
  const radius = low ? 141 : 134;
  const x = (CENTER + radius * Math.cos(mid)).toFixed(1);
  const y = (CENTER + radius * Math.sin(mid)).toFixed(1);
  let degrees = (mid * 180) / Math.PI + 90;
  if (low) degrees -= 180;
  return { x, y, transform: `rotate(${degrees.toFixed(1)} ${x} ${y})` };
}

export function at(radius: number, index: number, total: number) {
  const angle = angleOf(index + 0.5, total);
  return { x: CENTER + radius * Math.cos(angle), y: CENTER + radius * Math.sin(angle) };
}
