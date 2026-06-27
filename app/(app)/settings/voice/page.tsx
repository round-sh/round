import { DEFAULT_VOICE, readVoiceGuide } from "@/lib/ai/voice";

import { VoiceEditor } from "./voice-editor";

/**
 * Settings → Voice & tone. Reads the founder's saved voice guide (or shows the
 * starter template) and hands it to the editor. Always dynamic so a save round-
 * trips cleanly.
 */
export const dynamic = "force-dynamic";

export default function VoicePage() {
  const saved = readVoiceGuide();
  return <VoiceEditor initial={saved || DEFAULT_VOICE} hasSaved={Boolean(saved)} />;
}
