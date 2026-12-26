import Link from "next/link";
import { ProductMark } from "@/components/brand/product-mark";

export default function NotFound() {
  return (
    <div className="grid min-h-screen place-items-center px-6">
      <div className="max-w-sm text-center">
        <ProductMark className="mx-auto mb-6 h-10 w-10 text-brand-400" />
        <h1 className="text-[22px] font-semibold tracking-tight text-mist-100">This page does not exist</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-mist-400">
          The link may be old, or the record may have been removed.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex rounded-lg bg-brand-500 px-4 py-2 text-[14px] font-medium text-[var(--a-on)] hover:bg-brand-600"
        >
          Go to the home page
        </Link>
      </div>
    </div>
  );
}
