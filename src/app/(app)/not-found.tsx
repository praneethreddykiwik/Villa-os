import Link from "next/link";


export default function NotFound() {
  return (
    <div className="grid min-h-[60vh] place-items-center px-6">
      <div className="max-w-sm text-center">
        
        <h1 className="text-[22px] font-semibold tracking-tight text-mist-100">This page does not exist</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-mist-400">
          The link may be old, or the record may have been removed.
        </p>
        <Link
          href="/ops"
          className="mt-6 inline-flex rounded-lg bg-brand-500 px-4 py-2 text-[14px] font-medium text-[var(--a-on)] hover:bg-brand-600"
        >
          Back to my workspace
        </Link>
      </div>
    </div>
  );
}
