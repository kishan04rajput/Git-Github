import Link from "next/link";
import { ChapterMap } from "@/components/chapter-map";
import { Hero } from "@/components/hero";
import { SiteHeader } from "@/components/site-header";

export default function HomePage() {
  return (
    <>
      <SiteHeader />
      <main>
        <Hero />
        <ChapterMap />
        <section className="bg-field-deep px-5 py-16 md:px-10 md:py-20">
          <h2 className="display text-[clamp(1.9rem,4.2vw,3.5rem)]">Make the timelines match</h2>
          <p className="mt-4 max-w-[58ch] text-lg leading-relaxed">
            Each challenge shows you a goal and a timeline that isn&apos;t there yet. Bring back a
            lost branch, cut a commit out of the middle, and do it in as few commands as you can.
          </p>
          <Link href="/challenges" className="button button-primary mt-7">
            See the challenges
          </Link>
        </section>
        <section className="bg-field-raised px-5 py-16 md:px-10 md:py-20">
          <h2 className="display text-[clamp(1.9rem,4.2vw,3.5rem)]">Or just break things</h2>
          <p className="mt-4 max-w-[58ch] text-lg leading-relaxed">
            The sandbox has no tasks. Tangle a few branches, cause a conflict, lose a commit and dig
            it out again. Nothing you type touches the files on your computer.
          </p>
          <Link href="/sandbox" className="button button-primary mt-7">
            Open the sandbox
          </Link>
        </section>
      </main>
      <footer className="px-5 py-10 text-ink-muted md:px-10">
        <p className="max-w-[70ch] leading-relaxed">
          gitTimeline simulates Git in your browser to teach how it thinks. It covers the everyday
          commands, not every option. For the full story, read the{" "}
          <a href="https://git-scm.com/docs" className="text-ink underline underline-offset-4">
            official Git reference
          </a>
          .
        </p>
      </footer>
    </>
  );
}
