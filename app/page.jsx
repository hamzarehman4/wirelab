import dynamic from "next/dynamic";
import BandLoading from "../components/BandLoading";

const LabProjectsExperience = dynamic(() => import("../components/LabProjectsExperience"), { loading: BandLoading });

export default function ProjectsPage() {
  return <LabProjectsExperience />;
}
