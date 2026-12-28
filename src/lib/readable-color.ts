/**
 * A brand colour, darkened only as far as white lettering needs.
 *
 * Channel tiles carry a white initial on the channel's own colour. Several of
 * those colours are too pale for it, so the tile keeps its hue and gives up
 * just enough lightness to reach 4.5:1. Colours that already pass are untouched.
 */
export function badgeColor(hex: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  let c = [0, 2, 4].map((i) => parseInt(m[1]!.slice(i, i + 2), 16));
  const lum = () => {
    const [r, g, b] = c.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  while (1.05 / (lum() + 0.05) < 4.55) c = c.map((v) => Math.floor(v * 0.97));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}
