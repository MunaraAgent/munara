import React from "react";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { ConvergenceHero } from "@/components/hero/ConvergenceHero";
import { LandingSections } from "@/components/landing/LandingSections";

export default function HomePage() {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--background)]">
      <SiteHeader />
      <main className="flex-1">
        <ConvergenceHero />
        <LandingSections />
      </main>
      <SiteFooter />
    </div>
  );
}
