"use client";

import { useRouter } from "next/navigation";
import { ChevronRight, Folder, FolderOpen } from "lucide-react";
import { type DragEvent, useEffect, useRef, useState, useTransition } from "react";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import {
  createWorkspaceFile,
  createWorkspaceFolder,
  deleteWorkspacePath,
  moveWorkspacePath,
  renameWorkspacePath,
} from "@/lib/workspace/file-actions";

import { ConfirmRow, NameInput } from "./file-tree-inputs";
import { FolderActions } from "./file-tree-menus";
import {
  type CreateKind,
  DRAG_MIME,
  DROP_TARGET_CLASS,
  type SharedNodeProps,
  TOP_LEVEL_DEFAULT_OPEN,
  isDropForbidden,
  isProtectedPath,
} from "./file-tree-shared";

export function FolderNode(
  props: SharedNodeProps & {
    renderChild: (child: SharedNodeProps) => React.ReactNode;
  },
) {
  const {
    node,
    depth,
    activePath,
    dragOverPath,
    setDragOverPath,
    draggingPath,
    setDraggingPath,
    onCreated,
    renderChild,
  } = props;
  const router = useRouter();
  const containsActive =
    activePath != null &&
    (activePath === node.relPath || activePath.startsWith(`${node.relPath}/`));
  const defaultOpen = depth === 0 ? TOP_LEVEL_DEFAULT_OPEN.has(node.name) : false;
  const [open, setOpen] = useState<boolean>(defaultOpen || containsActive);
  const [renaming, setRenaming] = useState(false);
  const [creating, setCreating] = useState<CreateKind | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const protectedNode = isProtectedPath(node.relPath);
  const expandTimer = useRef<number | null>(null);

  function cancelExpand() {
    if (expandTimer.current != null) {
      window.clearTimeout(expandTimer.current);
      expandTimer.current = null;
    }
  }
  function scheduleExpand() {
    if (open || expandTimer.current != null) return;
    expandTimer.current = window.setTimeout(() => {
      setOpen(true);
      expandTimer.current = null;
    }, 600);
  }
  useEffect(() => cancelExpand, []);

  function startCreate(kind: CreateKind) {
    setOpen(true);
    setCreating(kind);
  }
  function handleSubmitCreate(name: string) {
    const kind = creating;
    if (!kind) return;
    startTransition(async () => {
      const action = kind === "file" ? createWorkspaceFile : createWorkspaceFolder;
      const res = await action(node.relPath, name);
      setCreating(null);
      if (!res.ok) return setError(res.error);
      setError(null);
      onCreated(res.data.relPath, kind);
      router.refresh();
    });
  }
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
      router.refresh();
    });
  }

  const forbidden = isDropForbidden(node.relPath, draggingPath);
  const isDropTarget = dragOverPath === node.relPath && !forbidden;
  const isSource = draggingPath === node.relPath;

  function onDragOver(e: DragEvent<HTMLLIElement>) {
    if (!e.dataTransfer.types.includes(DRAG_MIME)) return;
    // The nearest enclosing folder is the drop target; stop the event from
    // bubbling to ancestor folders (which would otherwise win and highlight).
    e.stopPropagation();
    e.preventDefault();
    if (forbidden) {
      e.dataTransfer.dropEffect = "none";
      cancelExpand();
      return;
    }
    e.dataTransfer.dropEffect = "move";
    scheduleExpand();
    if (dragOverPath !== node.relPath) setDragOverPath(node.relPath);
  }
  function onDragLeave(e: DragEvent<HTMLLIElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    cancelExpand();
    if (dragOverPath === node.relPath) setDragOverPath(null);
  }
  function clearDrag() {
    cancelExpand();
    setDragOverPath(null);
    setDraggingPath(null);
  }
  function onDrop(e: DragEvent<HTMLLIElement>) {
    e.stopPropagation();
    const src = e.dataTransfer.getData(DRAG_MIME);
    clearDrag();
    if (!src) return;
    e.preventDefault();
    if (src === node.relPath || isDropForbidden(node.relPath, src)) return;
    startTransition(async () => {
      const res = await moveWorkspacePath(src, node.relPath);
      if (!res.ok) return setError(res.error);
      setError(null);
      router.refresh();
    });
  }
  function onDragStart(e: DragEvent<HTMLButtonElement>) {
    if (protectedNode) {
      e.preventDefault();
      return;
    }
    e.stopPropagation();
    e.dataTransfer.setData(DRAG_MIME, node.relPath);
    e.dataTransfer.effectAllowed = "move";
    setDraggingPath(node.relPath);
  }

  return (
    <SidebarMenuItem
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onDragEnd={clearDrag}
      className={cn(
        "rounded-md transition-colors",
        isDropTarget && DROP_TARGET_CLASS,
        isSource && "opacity-50",
      )}
    >
      <Collapsible open={open} onOpenChange={setOpen}>
        {renaming ? (
          <div className="px-2 py-1">
            <NameInput
              initial={node.name}
              placeholder="Folder name"
              disabled={pending}
              onSubmit={handleSubmitRename}
              onCancel={() => setRenaming(false)}
            />
          </div>
        ) : (
          <div className="group/folder-row relative">
            <CollapsibleTrigger asChild>
              <SidebarMenuButton
                size="sm"
                className="group/folder gap-1.5"
                aria-expanded={open}
                draggable={!protectedNode}
                onDragStart={onDragStart}
              >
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
            <FolderActions
              name={node.name}
              relPath={node.relPath}
              protectedNode={protectedNode}
              onNewFile={() => startCreate("file")}
              onNewFolder={() => startCreate("folder")}
              onRename={() => setRenaming(true)}
              onDelete={() => setConfirmingDelete(true)}
            />
          </div>
        )}
        <CollapsibleContent>
          <SidebarMenuSub className="mx-2.5 gap-0.5 px-1.5">
            {creating ? (
              <SidebarMenuItem>
                <div className="px-2 py-1">
                  <NameInput
                    initial=""
                    placeholder={creating === "file" ? "filename.md" : "New folder"}
                    disabled={pending}
                    onSubmit={handleSubmitCreate}
                    onCancel={() => setCreating(null)}
                  />
                </div>
              </SidebarMenuItem>
            ) : null}
            {node.children && node.children.length > 0
              ? node.children.map((child) =>
                  renderChild({
                    node: child,
                    depth: depth + 1,
                    activePath,
                    dragOverPath,
                    setDragOverPath,
                    draggingPath,
                    setDraggingPath,
                    onCreated,
                  }),
                )
              : !creating && (
                  <div className="mx-3.5 px-3.5 py-1 text-[11px] text-muted-foreground">
                    empty
                  </div>
                )}
          </SidebarMenuSub>
        </CollapsibleContent>
      </Collapsible>
      {error ? (
        <div className="mx-2 mt-1 text-[11px] text-destructive">{error}</div>
      ) : null}
      {confirmingDelete ? (
        <ConfirmRow
          message={`Delete folder "${node.name}" and everything inside?`}
          pending={pending}
          onConfirm={handleDelete}
          onCancel={() => setConfirmingDelete(false)}
        />
      ) : null}
    </SidebarMenuItem>
  );
}
