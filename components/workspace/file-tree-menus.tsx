"use client";

import {
  ExternalLink,
  FilePlus,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Trash2,
} from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenuAction } from "@/components/ui/sidebar";

import { bridge } from "./file-tree-shared";

function RevealItem({ relPath }: { relPath: string }) {
  if (!bridge()?.reveal) return null;
  return (
    <DropdownMenuItem
      onSelect={(e) => {
        e.preventDefault();
        bridge()?.reveal?.(relPath);
      }}
    >
      <ExternalLink />
      Reveal in Finder
    </DropdownMenuItem>
  );
}

export function FolderActions({
  name,
  relPath,
  protectedNode,
  onNewFile,
  onNewFolder,
  onRename,
  onDelete,
}: {
  name: string;
  relPath: string;
  protectedNode: boolean;
  onNewFile: () => void;
  onNewFolder: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuAction
          aria-label={`Actions for ${name}`}
          className="opacity-0 transition-opacity group-focus-within/folder-row:opacity-100 group-hover/folder-row:opacity-100 aria-expanded:opacity-100"
        >
          <MoreHorizontal />
        </SidebarMenuAction>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start">
        <DropdownMenuItem onSelect={onNewFile}>
          <FilePlus />
          New file
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onNewFolder}>
          <FolderPlus />
          New folder
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onRename} disabled={protectedNode}>
          <Pencil />
          Rename
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={onDelete}
          disabled={protectedNode}
          variant="destructive"
        >
          <Trash2 />
          Delete
        </DropdownMenuItem>
        <RevealItem relPath={relPath} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function FileActions({
  name,
  relPath,
  protectedNode,
  onRename,
  onDelete,
}: {
  name: string;
  relPath: string;
  protectedNode: boolean;
  onRename: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuAction showOnHover aria-label={`Actions for ${name}`}>
          <MoreHorizontal />
        </SidebarMenuAction>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start">
        <DropdownMenuItem onSelect={onRename} disabled={protectedNode}>
          <Pencil />
          Rename
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={onDelete}
          disabled={protectedNode}
          variant="destructive"
        >
          <Trash2 />
          Delete
        </DropdownMenuItem>
        <RevealItem relPath={relPath} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
