import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LessonPlayer } from "@/components/lesson-player";
import { SiteHeader } from "@/components/site-header";
import { CHAPTERS, findChapter } from "@/content/chapters";

interface ChapterPageProps {
  params: Promise<{ chapter: string }>;
}

export const dynamicParams = false;

export function generateStaticParams() {
  return CHAPTERS.map(({ slug }) => ({ chapter: slug }));
}

export async function generateMetadata({ params }: ChapterPageProps): Promise<Metadata> {
  const chapter = findChapter((await params).chapter);
  return chapter ? { title: chapter.title, description: chapter.summary } : {};
}

export default async function ChapterPage({ params }: ChapterPageProps) {
  const chapter = findChapter((await params).chapter);
  if (!chapter) notFound();
  return (
    <div className="lg:flex lg:h-dvh lg:min-h-[660px] lg:flex-col">
      <SiteHeader />
      <LessonPlayer key={chapter.slug} slug={chapter.slug} />
    </div>
  );
}
