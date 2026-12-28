/* Series 1 is graphite so the dominant line matches the monochrome accent; the
   rest keep hue because separating five series without it is not possible. */
export const VIZ = [1, 2, 3, 4, 5, 6, 7].map((n) => `var(--viz-${n})`);
