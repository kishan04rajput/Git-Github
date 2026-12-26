import Link from "next/link";
import { SiteHeader } from "@/components/site-header";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="px-5 py-20 md:px-10">
        <h1 className="display text-[clamp(2.2rem,6vw,4.5rem)]">This page never happened</h1>
        <p className="mt-5 max-w-[54ch] text-lg leading-relaxed text-ink-muted">
          No timeline leads to this address. The chapters are all still where you left them.
        </p>
        <Link href="/#chapters" className="button button-primary mt-7">
          See the chapters
        </Link>
      </main>
    </>
  );
}
