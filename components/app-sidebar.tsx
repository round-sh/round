"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { ChevronRight, FilePlus, Folder, FolderOpen, FolderPlus } from "lucide-react";

import { dashboard, engage, groups, growth, isActive } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { closeWorkspace } from "@/lib/workspace/actions";
import type { FileNode } from "@/lib/workspace/files";
import type { WorkspaceInfo } from "@/lib/workspace/paths";

import { RoundWordmark } from "@/components/round-wordmark";
import { FileTree } from "@/components/workspace/file-tree";
import { SystemFiles } from "@/components/workspace/system-files";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";

/** localStorage key for which nav sections are collapsed. Absent = open. */
const NAV_OPEN_KEY = "round:nav-open";
const FILES_SECTION = "files";

/**
 * Active-row indicator: a left accent bar that fades in for the current page.
 * Instance-scoped (not baked into the shared primitive) so other surfaces that
 * use SidebarMenuButton/SubButton keep their default active treatment.
 */
const ACTIVE_INDICATOR =
  "relative before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-sidebar-primary before:opacity-0 before:transition-opacity data-active:before:opacity-100";

/**
 * Section header rows, sized to match top-level nav rows (e.g. Overview): same
 * height, icon size, type scale, and full-strength foreground. Overrides the
 * smaller/muted SidebarGroupLabel defaults via the component's tailwind-merge.
 */
const SECTION_HEADER =
  "h-8 gap-2 px-2 text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground";

function readStoredOpen(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(NAV_OPEN_KEY);
    return raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

/**
 * Open/closed state for the collapsible nav sections. Everything defaults to
 * open (SSR renders open, so hydration matches); stored collapses apply after
 * mount, and navigating into a section always reveals it.
 */
function useNavSections(pathname: string) {
  const [open, setOpen] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setOpen(readStoredOpen());
  }, []);

  useEffect(() => {
    const active = groups.find((g) => g.items.some((i) => isActive(pathname, i.url)));
    if (!active) return;
    setOpen((prev) => (prev[active.label] === false ? { ...prev, [active.label]: true } : prev));
  }, [pathname]);

  const isOpen = (key: string) => open[key] !== false;
  const toggle = (key: string) =>
    setOpen((prev) => {
      const next = { ...prev, [key]: !isOpenIn(prev, key) };
      try {
        localStorage.setItem(NAV_OPEN_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });

  return { isOpen, toggle };
}

function isOpenIn(map: Record<string, boolean>, key: string): boolean {
  return map[key] !== false;
}

/** Quiet section header: icon + label + trailing chevron, full-width toggle. */
function SectionTrigger({
  icon: Icon,
  label,
  className,
  ...props
}: React.ComponentProps<typeof CollapsibleTrigger> & {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
}) {
  return (
    <CollapsibleTrigger
      className={cn("group/section-trigger w-full", className)}
      {...props}
    >
      <Icon className="size-4" />
      <span className="truncate">{label}</span>
      <ChevronRight className="ml-auto size-3.5! text-sidebar-foreground/40 opacity-0 transition-[transform,opacity] group-hover/section-trigger:opacity-100 group-focus-visible/section-trigger:opacity-100 group-data-[state=open]/section-trigger:rotate-90 group-data-[state=open]/section-trigger:opacity-100" />
    </CollapsibleTrigger>
  );
}

type RoundBridge = { reveal?: (path: string) => void };
function bridge(): RoundBridge | undefined {
  return (globalThis as unknown as { round?: RoundBridge }).round;
}

function WorkspaceIndicator({ workspace }: { workspace?: WorkspaceInfo }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  if (!workspace) {
    return <span className="text-xs text-muted-foreground">All data stored locally</span>;
  }

  const name = workspace.company?.trim() || "Workspace";
  const canReveal = typeof bridge()?.reveal === "function";

  return (
    <div className="flex flex-col gap-1">
      <span className="truncate text-xs font-medium text-foreground" title={workspace.path}>
        {name}
      </span>
      <div className="mt-1 flex items-center gap-3 text-[11px]">
        {canReveal && (
          <button
            type="button"
            className="text-muted-foreground underline-offset-2 hover:underline"
            onClick={() => bridge()?.reveal?.(workspace.path)}
          >
            Reveal in Finder
          </button>
        )}
        <button
          type="button"
          className="flex items-center gap-1 text-muted-foreground underline-offset-2 hover:underline disabled:opacity-50"
          disabled={pending}
          onClick={() => startTransition(async () => { await closeWorkspace(); router.refresh(); })}
        >
          <FolderOpen className="size-3" /> Switch
        </button>
      </div>
    </div>
  );
}

export function AppSidebar({
  workspace,
  tree,
  systemTree,
}: {
  workspace?: WorkspaceInfo;
  tree?: FileNode[];
  systemTree?: FileNode[];
}) {
  const pathname = usePathname();
  const [rootCreate, setRootCreate] = useState<"file" | "folder" | null>(null);
  const { isOpen, toggle } = useNavSections(pathname);

  return (
    <Sidebar>
      <SidebarHeader className="px-3 py-3">
        <Link href="/overview" className="flex">
          <RoundWordmark className="h-8 w-auto text-foreground" />
        </Link>
      </SidebarHeader>

      <SidebarContent className="gap-1 px-2 py-2">
        <SidebarGroup className="p-0">
          <SidebarGroupContent>
            <SidebarMenu>
              {[dashboard, engage, growth].map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton
                    asChild
                    isActive={isActive(pathname, item.url)}
                    tooltip={item.title}
                    className={ACTIVE_INDICATOR}
                  >
                    <Link href={item.url}>
                      <item.icon className="size-4" />
                      <span>{item.title}</span>
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {groups.map((group) => (
          <Collapsible
            key={group.label}
            open={isOpen(group.label)}
            onOpenChange={() => toggle(group.label)}
            asChild
          >
            <SidebarGroup className="p-0">
              <SidebarGroupLabel asChild className={SECTION_HEADER}>
                <SectionTrigger icon={group.icon} label={group.label} />
              </SidebarGroupLabel>
              <CollapsibleContent>
                <SidebarGroupContent>
                  <SidebarMenuSub>
                    {group.items.map((item) => (
                      <SidebarMenuSubItem key={item.url}>
                        <SidebarMenuSubButton
                          asChild
                          isActive={isActive(pathname, item.url)}
                          className={ACTIVE_INDICATOR}
                        >
                          <Link href={item.url}>
                            <item.icon />
                            <span>{item.title}</span>
                          </Link>
                        </SidebarMenuSubButton>
                      </SidebarMenuSubItem>
                    ))}
                  </SidebarMenuSub>
                </SidebarGroupContent>
              </CollapsibleContent>
            </SidebarGroup>
          </Collapsible>
        ))}

        <Collapsible open={isOpen(FILES_SECTION)} onOpenChange={() => toggle(FILES_SECTION)} asChild>
          <SidebarGroup className="group/ws-files p-0">
            {/* Trigger and create-buttons are siblings — no nested buttons. */}
            <div className="flex items-center pr-1">
              <SidebarGroupLabel asChild className={cn(SECTION_HEADER, "min-w-0 flex-1")}>
                <SectionTrigger icon={Folder} label="Workspace Files" />
              </SidebarGroupLabel>
              <span className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-focus-within/ws-files:opacity-100 group-hover/ws-files:opacity-100">
                <button
                  type="button"
                  aria-label="New file at workspace root"
                  title="New file"
                  onClick={() => {
                    if (!isOpen(FILES_SECTION)) toggle(FILES_SECTION);
                    setRootCreate("file");
                  }}
                  className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                >
                  <FilePlus className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="New folder at workspace root"
                  title="New folder"
                  onClick={() => {
                    if (!isOpen(FILES_SECTION)) toggle(FILES_SECTION);
                    setRootCreate("folder");
                  }}
                  className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                >
                  <FolderPlus className="size-3.5" />
                </button>
              </span>
            </div>
            <CollapsibleContent>
              <SidebarGroupContent>
                <FileTree
                  tree={tree ?? []}
                  rootCreate={rootCreate}
                  onRootCreateHandled={() => setRootCreate(null)}
                />
                <SystemFiles tree={systemTree ?? []} />
              </SidebarGroupContent>
            </CollapsibleContent>
          </SidebarGroup>
        </Collapsible>
      </SidebarContent>

      <SidebarFooter className="px-3 py-3">
        <WorkspaceIndicator workspace={workspace} />
      </SidebarFooter>
    </Sidebar>
  );
}
