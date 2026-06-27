import { redirect } from "next/navigation";

import { AppSidebar } from "@/components/app-sidebar";
import { TerminalDock } from "@/components/terminal/terminal-panel";
import { TerminalProvider } from "@/components/terminal/terminal-provider";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import { partitionTree } from "@/components/workspace/file-tree-shared";
import { AppHeader } from "@/components/workspace/app-header";
import { AppShortcuts } from "@/components/workspace/app-shortcuts";
import { HeaderSlotProvider } from "@/components/workspace/header-slot";
import { ZenProvider } from "@/components/workspace/zen-provider";
import { getActiveWorkspaceInfo } from "@/lib/workspace/actions";
import { getWorkspaceTree } from "@/lib/workspace/files";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const workspace = await getActiveWorkspaceInfo();

  // No workspace open → send the founder to the create/open gate before any
  // app page (which would query round.db) gets a chance to render.
  if (!workspace) {
    redirect("/welcome");
  }

  const { files, system } = partitionTree(await getWorkspaceTree());

  return (
    <TooltipProvider delayDuration={0}>
      <SidebarProvider>
        <TerminalProvider>
          <ZenProvider>
            <HeaderSlotProvider>
              <AppShortcuts />
              <AppSidebar workspace={workspace} tree={files} systemTree={system} />
              <SidebarInset className="min-w-0">
                <AppHeader />
                <div className="@container/panel flex flex-1 flex-col gap-4 p-4 @3xl/panel:gap-6 @3xl/panel:p-6">
                  {children}
                </div>
              </SidebarInset>
              <TerminalDock />
            </HeaderSlotProvider>
          </ZenProvider>
        </TerminalProvider>
      </SidebarProvider>
    </TooltipProvider>
  );
}
