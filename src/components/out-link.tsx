import type { AnchorHTMLAttributes } from "react";

/** A link to a page on another site. With no address there is nothing to open, so nothing is drawn. */
export function OutLink({ href, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement>) {
  return href ? <a href={href} target="_blank" rel="noreferrer" {...rest} /> : null;
}
