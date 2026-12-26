import type { Metadata } from "next";
import { RichText } from "@/components/rich-text";
import { SiteHeader } from "@/components/site-header";
import { GIT_COMMAND_GROUPS, GIT_VERSION } from "@/content/git-commands";
import { isSimulatedCommand } from "@/git/run-command";

export const metadata: Metadata = {
  title: "Document",
  description: "Every Git command, with a short description of what it does.",
};

const COMMAND_COUNT = GIT_COMMAND_GROUPS.flatMap(({ commands }) => commands).length;

const toAnchor = (heading: string) => heading.toLowerCase().replaceAll(" ", "-");

export default function DocumentPage() {
  return (
    <>
      <SiteHeader />
      <main className="px-5 pb-20 pt-10 md:px-10 md:pt-16">
        <h1 className="display text-[clamp(2.2rem,6vw,4.5rem)]">Every Git command</h1>
        <p className="mt-5 max-w-[62ch] text-lg leading-relaxed text-ink-muted">
          All {COMMAND_COUNT} commands in Git {GIT_VERSION}, everyday ones first. The last group
          holds the small parts that other commands and scripts are built from, so you will rarely
          type those yourself.
        </p>
        <nav aria-label="Command groups" className="mt-6 flex max-w-5xl flex-wrap gap-x-6">
          {GIT_COMMAND_GROUPS.map(({ heading }) => (
            <a
              key={heading}
              href={`#${toAnchor(heading)}`}
              className="py-2 underline decoration-line underline-offset-4 hover:decoration-ink"
            >
              {heading}
            </a>
          ))}
        </nav>

        {GIT_COMMAND_GROUPS.map(({ heading, commands }) => (
          <section key={heading} id={toAnchor(heading)} className="mt-14 max-w-5xl scroll-mt-6">
            <h2 className="display text-2xl">{heading}</h2>
            <dl className="mt-4 divide-y divide-line border-y border-line">
              {commands.map(([command, meaning]) => (
                <div
                  key={command}
                  className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-x-4 py-2.5 md:grid-cols-[17rem_minmax(0,1fr)] md:gap-x-6"
                >
                  <dt className="font-mono text-sm leading-6 wrap-break-word text-gold md:text-base">{command}</dt>
                  <dd>
                    <RichText text={meaning} />
                    {isSimulatedCommand(command.replace("git ", "")) && (
                      <span className="text-relief"> Works in the sandbox.</span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </main>
    </>
  );
}
