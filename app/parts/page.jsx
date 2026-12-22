import dynamic from "next/dynamic";
import LabLoading from "../../components/LabLoading";

const LabComponentsExperience = dynamic(() => import("../../components/LabComponentsExperience"), { loading: LabLoading });

export const metadata = { title: "Parts library — WireLab" };

export default function PartsPage() {
  return <LabComponentsExperience />;
}
