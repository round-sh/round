"use client";

import type { ComponentPropsWithoutRef, MouseEvent } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

/**
 * Compact renderer for the executive signals digest — sheet-scale type, not
 * the page-scale MarkdownPreview. The digest's inline [n] citations are
 * rewritten to #signal-n links and scrolled into view on click (plain hash
 * hrefs are unreliable inside the sheet's overflow container and would mutate
 * the URL). Raw HTML stays disabled, same as MarkdownPreview.
 */

function scrollToSignal(e: MouseEvent<HTMLAnchorElement>, href: string) {
  e.preventDefault();
  // Out-of-range citations find no element — the click is a harmless no-op.
  const target = document.getElementById(href.slice(1));
  if (!target) return;
  target.scrollIntoView({ behavior: "smooth", block: "center" });
  // Close the loop between the digest claim and its source: a brief accent ring
  // flash on the row jumped to. The CSS keyframe is gated motion-safe (see
  // globals.css), so reduced-motion users get a clean instant jump with no pulse.
  target.classList.remove("signal-flash");
  // Force a reflow so re-adding the class restarts the animation on rapid clicks.
  void target.offsetWidth;
  target.classList.add("signal-flash");
  window.setTimeout(() => target.classList.remove("signal-flash"), 900);
}

const components: Components = {
  p: (props: ComponentPropsWithoutRef<"p">) => (
    <p className="my-2 text-sm leading-6 text-foreground first:mt-0 last:mb-0" {...props} />
  ),
  ul: (props: ComponentPropsWithoutRef<"ul">) => (
    <ul className="my-2 flex list-disc flex-col gap-1.5 pl-4 first:mt-0 last:mb-0" {...props} />
  ),
  ol: (props: ComponentPropsWithoutRef<"ol">) => (
    <ol className="my-2 flex list-decimal flex-col gap-1.5 pl-4 first:mt-0 last:mb-0" {...props} />
  ),
  li: (props: ComponentPropsWithoutRef<"li">) => (
    <li className="text-sm leading-6 text-foreground" {...props} />
  ),
  strong: (props: ComponentPropsWithoutRef<"strong">) => (
    <strong className="font-semibold text-foreground" {...props} />
  ),
  a: ({ href, children, ...props }: ComponentPropsWithoutRef<"a">) =>
    href?.startsWith("#") ? (
      <a
        href={href}
        onClick={(e) => scrollToSignal(e, href)}
        className="rounded bg-muted px-1 align-text-top text-[10px] font-medium tabular-nums text-primary no-underline hover:bg-primary/10"
        {...props}
      >
        {children}
      </a>
    ) : (
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="text-primary underline underline-offset-2"
        {...props}
      >
        {children}
      </a>
    ),
};

export function SignalsDigest({ content }: { content: string }) {
  // [3] → [3](#signal-3); [2][5] handled by global replace. Skip markers that
  // are already link syntax (followed by "(").
  const linked = content.replace(/\[(\d+)\](?!\()/g, (_m, n: string) => `[${n}](#signal-${n})`);
  return (
    <Markdown remarkPlugins={[remarkGfm]} components={components}>
      {linked}
    </Markdown>
  );
}
