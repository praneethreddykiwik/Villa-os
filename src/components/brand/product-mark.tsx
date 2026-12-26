/**
 * The PROPREAL 360 mark: a house inside a turning ring.
 *
 * Inline rather than an <img> so it takes its colour from `currentColor` and
 * follows the theme. The same paths are in public/brand/propreal-360-mark.svg
 * and app/icon.svg; change all three together.
 */
export function ProductMark({
  size = 24,
  className,
  title,
}: {
  size?: number;
  className?: string;
  /** Pass a title only where the mark is the sole label; otherwise decorative. */
  title?: string;
}) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      <g fill="none" stroke="currentColor" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round">
        <path d="M56 22A26 26 0 1 1 42 8" />
        <path d="M50.5 13.5H50.6" />
        <path d="M19 32L32 21L45 32" />
        <path d="M24 32V44H40V32" />
      </g>
    </svg>
  );
}
