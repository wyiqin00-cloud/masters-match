import { getAtlasSchools } from "@/lib/data";
import { HomeFlowStudio } from "@/components/HomeFlowStudio";

export default function HomePage() {
  return <HomeFlowStudio atlasSchools={getAtlasSchools()} />;
}
