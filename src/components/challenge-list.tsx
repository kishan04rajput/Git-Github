"use client";

import Link from "next/link";
import { CHALLENGES } from "@/content/challenges";
import { useBestResults } from "@/progress/solved-challenges";
import { countShortestAnswer, describeCommandCount } from "@/session/challenge-session";

export function ChallengeList() {
  const bestResults = useBestResults();
  return (
    <ol className="mt-12 max-w-5xl divide-y divide-line border-y border-line">
      {CHALLENGES.map((challenge) => {
        const { slug, title, summary } = challenge;
        const bestCount = bestResults.get(slug);
        const shortestCount = countShortestAnswer(challenge);
        return (
          <li key={slug}>
            <Link
              href={`/challenges/${slug}`}
              className="group grid gap-x-10 gap-y-1 py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,16rem)] md:items-baseline"
            >
              <span>
                <span className="display block text-2xl decoration-2 underline-offset-4 group-hover:underline">
                  {title}
                </span>
                <span className="mt-1.5 block text-lg text-ink-muted">{summary}</span>
              </span>
              <span className={bestCount === undefined ? "text-ink-muted" : "text-relief"}>
                {bestCount === undefined
                  ? `Can be done in ${describeCommandCount(shortestCount)}`
                  : bestCount <= shortestCount
                    ? `Solved in ${describeCommandCount(bestCount)}, the fewest we know`
                    : `Solved in ${describeCommandCount(bestCount)}, can be done in ${shortestCount}`}
              </span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
