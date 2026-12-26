import { notFound } from "next/navigation";
import { getProgramDetail } from "@/lib/data";
import { ProgramDetailClient } from "@/components/ProgramDetailClient";
import { getAIPublicStatus } from "@/lib/ai";

export default async function ProgramDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const detail = getProgramDetail(decodeURIComponent(id));
  if (!detail) notFound();

  return (
    <ProgramDetailClient
      program={detail.program}
      school={detail.school}
      rules={detail.rules}
      programCases={detail.programCases}
      schoolCases={detail.schoolCases}
      sources={detail.sources}
      aiStatus={getAIPublicStatus()}
    />
  );
}
