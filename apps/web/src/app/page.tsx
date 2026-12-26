import { getAtlasSchools } from "@/lib/data";
import { SandboxStudio } from "@/components/SandboxStudio";
import {
  DEFAULT_SANDBOX_STATE,
  evaluateSandbox,
} from "@/lib/agent/sandbox";
import { getAIPublicStatus } from "@/lib/ai";

export default function HomePage() {
  const initialEvaluation = evaluateSandbox(DEFAULT_SANDBOX_STATE);
  const aiStatus = getAIPublicStatus();

  return (
    <SandboxStudio
      initialEvaluation={initialEvaluation}
      atlasSchools={getAtlasSchools()}
      toolsAvailable={aiStatus.available}
      aiDisplayName={aiStatus.displayName}
    />
  );
}
