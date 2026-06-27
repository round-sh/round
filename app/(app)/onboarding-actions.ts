"use server";

import { getOnboardingStatus, type OnboardingStatus } from "@/lib/onboarding/status";

/** Server action behind the header onboarding control. The control re-fetches on
 * navigation, so steps tick off as the founder configures the workspace. */
export async function fetchOnboardingStatus(): Promise<OnboardingStatus> {
  return getOnboardingStatus();
}
