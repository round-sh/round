"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { File as FileIcon } from "lucide-react";
import { type DragEvent, useState, useTransition } from "react";

import { SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import {
  deleteWorkspacePath,
  renameWorkspacePath,
} from "@/lib/workspace/file-actions";

import { ConfirmRow, NameInput } from "./file-tree-inputs";
import { FileActions } from "./file-tree-menus";
import {
  DRAG_MIME,
  type SharedNodeProps,
  fileHref,
  isProtectedPath,
} from "./file-tree-shared";

export function FileLeaf({
  node,
  activePath,
  draggingPath,
  setDraggingPath,
}: Pick<
  SharedNodeProps,
  "node" | "activePath" | "draggingPath" | "setDraggingPath"
>) {
  const router = useRouter();
  const [renaming, setRenaming] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const isActive = activePath === node.relPath;
  const protectedNode = isProtectedPath(node.relPath);
  const isSource = draggingPath === node.relPath;

  function handleSubmitRename(newName: string) {
    startTransition(async () => {
      const res = await renameWorkspacePath(node.relPath, newName);
      setRenaming(false);
      if (!res.ok) return setError(res.error);
      setError(null);
      router.refresh();
    });
  }
  function handleDelete() {
    startTransition(async () => {
      const res = await deleteWorkspacePath(node.relPath);
      setConfirmingDelete(false);
      if (!res.ok) return setError(res.error);
      setError(null);
      if (isActive) router.push("/files");
      router.refresh();
    });
  }
  function onDragStart(e: DragEvent<HTMLAnchorElement>) {
    if (protectedNode) {
      e.preventDefault();
      return;
    }
    e.dataTransfer.setData(DRAG_MIME, node.relPath);
    e.dataTransfer.effectAllowed = "move";
    setDraggingPath(node.relPath);
  }

  return (
    <SidebarMenuItem
      onDragEnd={() => setDraggingPath(null)}
      className={cn(isSource && "opacity-50")}
    >
      {renaming ? (
        <div className="px-2 py-1">
          <NameInput
            initial={node.name}
            placeholder="File name"
            disabled={pending}
            onSubmit={handleSubmitRename}
            onCancel={() => setRenaming(false)}
          />
        </div>
      ) : (
        <>
          <SidebarMenuButton
            asChild
            size="sm"
            isActive={isActive}
            className="gap-1.5 pl-[1.625rem]"
            tooltip={node.name}
          >
            <Link
              href={fileHref(node.relPath)}
              draggable={!protectedNode}
              onDragStart={onDragStart}
            >
              <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{node.name}</span>
            </Link>
          </SidebarMenuButton>
          <FileActions
            name={node.name}
            relPath={node.relPath}
            protectedNode={protectedNode}
            onRename={() => setRenaming(true)}
            onDelete={() => setConfirmingDelete(true)}
          />
        </>
      )}
      {error ? (
        <div className="mx-2 mt-1 text-[11px] text-destructive">{error}</div>
      ) : null}
      {confirmingDelete ? (
        <ConfirmRow
          message={`Delete "${node.name}"?`}
          pending={pending}
          onConfirm={handleDelete}
          onCancel={() => setConfirmingDelete(false)}
        />
      ) : null}
    </SidebarMenuItem>
  );
}
