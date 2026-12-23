import { getAtlasSchools } from "@/lib/data";
import { SandboxStudio } from "@/components/SandboxStudio";
import {
  DEFAULT_SANDBOX_STATE,
  evaluateSandbox,
} from "@/lib/agent/sandbox";

export default function HomePage() {
  const initialEvaluation = evaluateSandbox(DEFAULT_SANDBOX_STATE);

  return (
    <SandboxStudio
      initialEvaluation={initialEvaluation}
      atlasSchools={getAtlasSchools()}
      toolsAvailable={Boolean(process.env.DEEPSEEK_API_KEY?.trim())}
    />
  );
}
