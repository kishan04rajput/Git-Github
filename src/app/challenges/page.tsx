import type { Metadata } from "next";
import { ChallengeList } from "@/components/challenge-list";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Challenges",
  description: "Make your timeline match the goal, in as few Git commands as you can.",
};

export default function ChallengesPage() {
  return (
    <>
      <SiteHeader />
      <main className="px-5 py-14 md:px-10 md:py-20">
        <h1 className="display text-[clamp(1.9rem,4.2vw,3.5rem)]">Challenges</h1>
        <p className="mt-4 max-w-[58ch] text-lg leading-relaxed text-ink-muted">
          You get two timelines: yours and the goal. Use any commands you like to make them match, in
          as few as you can. They get harder from top to bottom.
        </p>
        <ChallengeList />
      </main>
    </>
  );
}
