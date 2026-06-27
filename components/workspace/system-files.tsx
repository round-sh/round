"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  ChevronRight,
  File as FileIcon,
  Folder,
  FolderOpen,
} from "lucide-react";
import { useState } from "react";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import type { FileNode } from "@/lib/workspace/files";

import { fileHref } from "./file-tree-shared";

/**
 * A single node inside the System group. Deliberately read-only — these are
 * databases, agent state, and tooling config, so there is no drag, rename,
 * delete, or create. Files still open in the previewer; folders just expand.
 */
function ReadOnlyNode({
  node,
  activePath,
}: {
  node: FileNode;
  activePath: string | null;
}) {
  const [open, setOpen] = useState(false);

  if (node.type === "dir") {
    return (
      <SidebarMenuItem>
        <Collapsible open={open} onOpenChange={setOpen}>
          <CollapsibleTrigger asChild>
            <SidebarMenuButton size="sm" className="gap-1.5" aria-expanded={open}>
              <ChevronRight
                className={cn(
                  "size-3.5 shrink-0 text-muted-foreground transition-transform",
                  open && "rotate-90",
                )}
              />
              {open ? (
                <FolderOpen className="size-4 shrink-0" />
              ) : (
                <Folder className="size-4 shrink-0" />
              )}
              <span className="truncate">{node.name}</span>
            </SidebarMenuButton>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <SidebarMenuSub className="mx-2.5 gap-0.5 px-1.5">
              {node.children && node.children.length > 0 ? (
                node.children.map((child) => (
                  <ReadOnlyNode
                    key={child.relPath}
                    node={child}
                    activePath={activePath}
                  />
                ))
              ) : (
                <div className="mx-3.5 px-3.5 py-1 text-[11px] text-muted-foreground">
                  empty
                </div>
              )}
            </SidebarMenuSub>
          </CollapsibleContent>
        </Collapsible>
      </SidebarMenuItem>
    );
  }

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        size="sm"
        isActive={activePath === node.relPath}
        className="gap-1.5 pl-[1.625rem]"
        tooltip={node.name}
      >
        <Link href={fileHref(node.relPath)} draggable={false}>
          <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{node.name}</span>
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/**
 * Collapsed-by-default "System" group at the foot of the workspace file list.
 * Holds the machinery the founder never edits (local DBs, `.round`, tooling
 * config) so the main list stays focused on company / data room / investors /
 * progress. Renders nothing when there is no machinery to tuck away.
 */
export function SystemFiles({ tree }: { tree: FileNode[] }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activePath = pathname === "/files" ? searchParams.get("path") : null;
  const [open, setOpen] = useState(false);

  if (tree.length === 0) return null;

  return (
    <SidebarMenu className="mt-0.5">
      <SidebarMenuItem>
        <Collapsible open={open} onOpenChange={setOpen}>
          <CollapsibleTrigger asChild>
            <SidebarMenuButton
              size="sm"
              className="gap-1.5 text-muted-foreground"
              aria-expanded={open}
            >
              <ChevronRight
                className={cn(
                  "size-3.5 shrink-0 transition-transform",
                  open && "rotate-90",
                )}
              />
              {open ? (
                <FolderOpen className="size-4 shrink-0" />
              ) : (
                <Folder className="size-4 shrink-0" />
              )}
              <span className="truncate">System</span>
            </SidebarMenuButton>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <SidebarMenuSub className="mx-2.5 gap-0.5 px-1.5">
              {tree.map((node) => (
                <ReadOnlyNode
                  key={node.relPath}
                  node={node}
                  activePath={activePath}
                />
              ))}
            </SidebarMenuSub>
          </CollapsibleContent>
        </Collapsible>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
