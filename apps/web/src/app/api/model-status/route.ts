import { NextResponse } from "next/server";
import { getAIPublicStatus } from "@/lib/ai";

/**
 * Public, unauthenticated status of the deployment's default model (#63).
 * Exposes availability + display name only — never any key material.
 */
export async function GET() {
  const status = getAIPublicStatus();
  return NextResponse.json(
    { defaultModel: status },
    { headers: { "Cache-Control": "no-store" } }
  );
}
