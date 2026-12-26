import { PRODUCT_NAME } from "@/lib/product";
import clsx from "clsx";
import { ProductMark } from "../brand/product-mark";

/**
 * The product mark on the sign-in screens.
 *
 * The orbit ring behind it is the motion the page was designed around.
 */
export function AuthMark({ size = 52 }: { size?: number }) {
  return (
    <span className="auth-mark shrink-0" style={{ width: size, height: size }} aria-hidden="true">
      <span className="auth-mark-orbit" />
      <ProductMark size={Math.round(size * 0.56)} className="text-[color:var(--color-brand-400)]" />
    </span>
  );
}

export function WordMark({ className }: { className?: string }) {
  return (
    <span className={clsx("font-semibold tracking-tight text-mist-100", className)}>{PRODUCT_NAME}</span>
  );
}
