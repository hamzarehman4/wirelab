import dynamic from "next/dynamic";
import BandLoading from "../../components/BandLoading";

const LabComponentsExperience = dynamic(() => import("../../components/LabComponentsExperience"), { loading: BandLoading });

export const metadata = { title: "Parts library — WireLab" };

export default function PartsPage() {
  return <LabComponentsExperience />;
}
