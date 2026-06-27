"use client";

import { FileLeaf } from "./file-tree-file";
import { FolderNode } from "./file-tree-folder";
import { type SharedNodeProps } from "./file-tree-shared";

export function TreeNode(props: SharedNodeProps) {
  if (props.node.type === "dir") {
    return (
      <FolderNode
        {...props}
        renderChild={(child) => <TreeNode key={child.node.relPath} {...child} />}
      />
    );
  }
  return (
    <FileLeaf
      node={props.node}
      activePath={props.activePath}
      draggingPath={props.draggingPath}
      setDraggingPath={props.setDraggingPath}
    />
  );
}
