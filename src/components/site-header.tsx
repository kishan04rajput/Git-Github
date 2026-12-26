import Link from "next/link";

export function SiteHeader() {
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 px-5 py-3 md:px-10">
      <Link href="/" className="display py-2 text-xl">
        gitTimeline
      </Link>
      <nav aria-label="Main" className="flex gap-6">
        <Link href="/#chapters" className="py-2 underline-offset-4 hover:underline">
          Chapters
        </Link>
        <Link href="/challenges" className="py-2 underline-offset-4 hover:underline">
          Challenges
        </Link>
        <Link href="/sandbox" className="py-2 underline-offset-4 hover:underline">
          Sandbox
        </Link>
      </nav>
    </header>
  );
}
