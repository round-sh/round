"use client";

import { useRouter, usePathname, useSearchParams } from "next/navigation";
import {
  type DragEvent,
  useCallback,
  useState,
  useTransition,
} from "react";

import { SidebarMenu, SidebarMenuItem } from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import {
  createWorkspaceFile,
  createWorkspaceFolder,
  moveWorkspacePath,
} from "@/lib/workspace/file-actions";
import type { FileNode } from "@/lib/workspace/files";

import { NameInput } from "./file-tree-inputs";
import { TreeNode } from "./file-tree-node";
import {
  type CreateKind,
  DRAG_MIME,
  DROP_TARGET_CLASS,
  fileHref,
} from "./file-tree-shared";

export function FileTree({
  tree,
  rootCreate,
  onRootCreateHandled,
}: {
  tree: FileNode[];
  rootCreate?: CreateKind | null;
  onRootCreateHandled?: () => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activePath = pathname === "/files" ? searchParams.get("path") : null;
  const [dragOverPath, setDragOverPath] = useState<string | null>(null);
  const [draggingPath, setDraggingPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const onCreated = useCallback(
    (relPath: string, kind: CreateKind) => {
      if (kind === "file") router.push(fileHref(relPath));
    },
    [router],
  );

  function handleRootCreate(name: string) {
    const kind = rootCreate;
    if (!kind) return;
    startTransition(async () => {
      const action = kind === "file" ? createWorkspaceFile : createWorkspaceFolder;
      const res = await action("", name);
      onRootCreateHandled?.();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setError(null);
      onCreated(res.data.relPath, kind);
      router.refresh();
    });
  }

  // Only top-level items can be moved to the root; nested items resolve to root
  // as their destination. Folder/file handlers stopPropagation, so this fires
  // only over the container's own padding (true "root" area).
  const canDropAtRoot = draggingPath != null && draggingPath.includes("/");
  const rootActive = dragOverPath === "" && canDropAtRoot;

  function onRootDragOver(e: DragEvent<HTMLDivElement>) {
    if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
    e.preventDefault();
    if (!canDropAtRoot) {
      e.dataTransfer.dropEffect = "none";
      return;
    }
    e.dataTransfer.dropEffect = "move";
    if (dragOverPath !== "") setDragOverPath("");
  }
  function onRootDragLeave(e: DragEvent<HTMLDivElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    if (dragOverPath === "") setDragOverPath(null);
  }
  function clearDrag() {
    setDragOverPath(null);
    setDraggingPath(null);
  }
  function onRootDrop(e: DragEvent<HTMLDivElement>) {
    const src = e.dataTransfer.getData(DRAG_MIME);
    clearDrag();
    if (!src) return;
    e.preventDefault();
    if (!src.includes("/")) return;
    startTransition(async () => {
      const res = await moveWorkspacePath(src, "");
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setError(null);
      router.refresh();
    });
  }

  if (tree.length === 0 && !rootCreate) {
    return (
      <div className="px-3 py-2 text-xs text-muted-foreground">
        No workspace files
      </div>
    );
  }

  return (
    <div
      onDragOver={onRootDragOver}
      onDragLeave={onRootDragLeave}
      onDrop={onRootDrop}
      onDragEnd={clearDrag}
      className={cn(
        "rounded-md p-0.5 transition-colors",
        rootActive && DROP_TARGET_CLASS,
      )}
    >
      {error ? (
        <div className="mx-2 mb-1 text-[11px] text-destructive">{error}</div>
      ) : null}
      {rootActive ? (
        <div className="mx-1 mb-1 rounded px-2 py-0.5 text-[11px] font-medium text-sidebar-accent-foreground">
          Move to workspace root
        </div>
      ) : null}
      <SidebarMenu>
        {rootCreate ? (
          <SidebarMenuItem>
            <div className="px-2 py-1">
              <NameInput
                initial=""
                placeholder={rootCreate === "file" ? "filename.md" : "New folder"}
                disabled={pending}
                onSubmit={handleRootCreate}
                onCancel={() => onRootCreateHandled?.()}
              />
            </div>
          </SidebarMenuItem>
        ) : null}
        {tree.map((node) => (
          <TreeNode
            key={node.relPath}
            node={node}
            depth={0}
            activePath={activePath}
            dragOverPath={dragOverPath}
            setDragOverPath={setDragOverPath}
            draggingPath={draggingPath}
            setDraggingPath={setDraggingPath}
            onCreated={onCreated}
          />
        ))}
      </SidebarMenu>
    </div>
  );
}
