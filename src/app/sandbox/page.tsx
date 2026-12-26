import type { Metadata } from "next";
import { Sandbox } from "@/components/sandbox";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Sandbox",
  description: "Try any Git command on a timeline you can't break.",
};

export default function SandboxPage() {
  return (
    <div className="lg:flex lg:h-dvh lg:min-h-[660px] lg:flex-col">
      <SiteHeader />
      <Sandbox />
    </div>
  );
}
