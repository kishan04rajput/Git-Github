import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChallengePlayer } from "@/components/challenge-player";
import { SiteHeader } from "@/components/site-header";
import { CHALLENGES, findChallenge } from "@/content/challenges";

interface ChallengePageProps {
  params: Promise<{ challenge: string }>;
}

export const dynamicParams = false;

export function generateStaticParams() {
  return CHALLENGES.map(({ slug }) => ({ challenge: slug }));
}

export async function generateMetadata({ params }: ChallengePageProps): Promise<Metadata> {
  const challenge = findChallenge((await params).challenge);
  return challenge ? { title: challenge.title, description: challenge.summary } : {};
}

export default async function ChallengePage({ params }: ChallengePageProps) {
  const challenge = findChallenge((await params).challenge);
  if (!challenge) notFound();
  return (
    <div className="lg:flex lg:h-dvh lg:min-h-[660px] lg:flex-col">
      <SiteHeader />
      <ChallengePlayer key={challenge.slug} slug={challenge.slug} />
    </div>
  );
}
