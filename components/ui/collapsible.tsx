"use client"

import * as React from "react"
import { Collapsible as CollapsiblePrimitive } from "radix-ui"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"

import { ease, spring } from "@/lib/motion"

/** Lets CollapsibleContent read live open state to drive AnimatePresence. */
const CollapsibleOpenContext = React.createContext(false)

function Collapsible({
  open,
  defaultOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.Root>) {
  // Mirror Radix's open state (controlled or uncontrolled) so Content can
  // spring its height via AnimatePresence while Radix still owns data-state,
  // aria, and keyboard behaviour.
  const [internalOpen, setInternalOpen] = React.useState(defaultOpen ?? false)
  const isControlled = open !== undefined
  const actualOpen = isControlled ? open : internalOpen

  const handleOpenChange = React.useCallback(
    (next: boolean) => {
      if (!isControlled) setInternalOpen(next)
      onOpenChange?.(next)
    },
    [isControlled, onOpenChange]
  )

  return (
    <CollapsibleOpenContext.Provider value={actualOpen}>
      <CollapsiblePrimitive.Root
        data-slot="collapsible"
        open={open}
        defaultOpen={defaultOpen}
        onOpenChange={handleOpenChange}
        {...props}
      />
    </CollapsibleOpenContext.Provider>
  )
}

function CollapsibleTrigger({
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.CollapsibleTrigger>) {
  return (
    <CollapsiblePrimitive.CollapsibleTrigger
      data-slot="collapsible-trigger"
      {...props}
    />
  )
}

function CollapsibleContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof CollapsiblePrimitive.CollapsibleContent>) {
  const open = React.useContext(CollapsibleOpenContext)
  const reduce = useReducedMotion()

  return (
    <AnimatePresence initial={false}>
      {open && (
        <CollapsiblePrimitive.CollapsibleContent asChild forceMount {...props}>
          <motion.div
            data-slot="collapsible-content"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{
              height: 0,
              opacity: 0,
              transition: reduce
                ? { duration: 0 }
                : {
                    height: { duration: 0.2, ease: ease.in },
                    opacity: { duration: 0.12, ease: ease.in },
                  },
            }}
            transition={
              reduce
                ? { duration: 0 }
                : {
                    // A touch of spring so the panel feels like it pops open,
                    // without the bouncy "jello" overshoot.
                    height: spring.gentle,
                    opacity: { duration: 0.18, ease: ease.out },
                  }
            }
            style={{ overflow: "hidden" }}
            className={className}
          >
            {children}
          </motion.div>
        </CollapsiblePrimitive.CollapsibleContent>
      )}
    </AnimatePresence>
  )
}

export { Collapsible, CollapsibleTrigger, CollapsibleContent }
