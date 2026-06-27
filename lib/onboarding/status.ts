import { count } from "drizzle-orm";

import { db } from "@/db";
import { investors, scenarios } from "@/db/schema";
import { hasAnthropicKey } from "@/lib/ai/anthropic";
import { hasExaKey } from "@/lib/signals/exa";
import { activeScenario } from "@/lib/round/raise";
import { readEngageConfig } from "@/lib/twitter/config";
import { companyProfileHasOneLiner } from "@/lib/workspace/profile";

/**
 * Onboarding completion, computed from real workspace state — what the header
 * setup checklist renders. Every step's `done` is derived from a cheap local
 * signal (env key, a scenario field, a row count, a config file), so steps
 * auto-check as the founder configures. No network, no writes.
 */

export type OnboardingStep = {
  id: string;
  label: string;
  hint: string;
  done: boolean;
  href: string;
  /** Optional steps don't count toward the required-completion percentage. */
  optional?: boolean;
};

export type OnboardingStatus = {
  steps: OnboardingStep[];
  /** Required steps completed / total required. */
  done: number;
  total: number;
  percent: number;
  /** True once every required step is done. */
  complete: boolean;
};

export function getOnboardingStatus(): OnboardingStatus {
  const scn = (() => {
    try {
      return activeScenario(db.select().from(scenarios).all());
    } catch {
      return null;
    }
  })();

  const investorCount = (() => {
    try {
      return db.select({ c: count() }).from(investors).get()?.c ?? 0;
    } catch {
      return 0;
    }
  })();

  const selfHandle = (() => {
    try {
      return readEngageConfig().selfHandle;
    } catch {
      return null;
    }
  })();

  const steps: OnboardingStep[] = [
    {
      id: "keys",
      label: "Connect API keys",
      hint: "Anthropic + Exa power research, drafting, and signals.",
      done: hasAnthropicKey() && hasExaKey(),
      href: "/settings/connectors",
    },
    {
      id: "profile",
      label: "Company profile",
      hint: "One-liner, stage, sector — the context every draft is grounded in.",
      done: companyProfileHasOneLiner(),
      href: "/settings/company",
    },
    {
      id: "round",
      label: "Round details",
      hint: "Target raise, round type, valuation.",
      done: (scn?.rounds?.length ?? 0) > 0,
      href: "/round/setup",
    },
    {
      id: "use-of-funds",
      label: "Use of funds",
      hint: "How the raise gets spent.",
      done: (scn?.spend?.length ?? 0) > 0,
      href: "/round/use-of-funds",
    },
    {
      id: "founders",
      label: "Founders & cap table",
      hint: "Add founders so the cap table and growth model render.",
      done: (scn?.founders?.length ?? 0) > 0,
      href: "/round/setup",
    },
    {
      id: "investors",
      label: "Add your investors",
      hint: "Import a list or add targets to start the pipeline.",
      done: investorCount > 0,
      href: "/crm/investors",
    },
    {
      id: "x-feed",
      label: "Set up the X feed",
      hint: "Add your X handle to the engage config (optional).",
      done: Boolean(selfHandle?.trim()),
      href: "/engage",
      optional: true,
    },
  ];

  const required = steps.filter((s) => !s.optional);
  const done = required.filter((s) => s.done).length;
  const total = required.length;
  return {
    steps,
    done,
    total,
    percent: total === 0 ? 100 : Math.round((done / total) * 100),
    complete: done === total,
  };
}
