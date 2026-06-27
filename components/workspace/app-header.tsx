"use client";

import { usePathname } from "next/navigation";

import { TerminalToggle } from "@/components/terminal/terminal-panel";
import { Separator } from "@/components/ui/separator";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { AccentPicker } from "@/components/workspace/accent-picker";
import { HeaderSlotTarget } from "@/components/workspace/header-slot";
import { OnboardingControl } from "@/components/workspace/onboarding-control";
import { ThemeToggle } from "@/components/workspace/theme-toggle";
import { useZen } from "@/components/workspace/zen-provider";
import { pageTitle } from "@/lib/nav";

/** Top app bar. Unmounts entirely in zen mode so content fills the window. */
export function AppHeader() {
  const { zen } = useZen();
  const pathname = usePathname();
  if (zen) return null;

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
      <SidebarTrigger className="-ml-1" />
      <span className="truncate font-heading text-[15px] font-normal text-foreground">{pageTitle(pathname)}</span>
      <div className="ml-auto flex items-center gap-0.5">
        <HeaderSlotTarget />
        {/* Only meaningful when a route projects controls into the slot. */}
        <Separator orientation="vertical" className="mx-1 h-4 peer-empty:hidden" />
        <OnboardingControl />
        <AccentPicker />
        <ThemeToggle />
        <TerminalToggle />
      </div>
    </header>
  );
}
