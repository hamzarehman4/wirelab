import dynamic from "next/dynamic";
import LabLoading from "../components/LabLoading";

const LabProjectsExperience = dynamic(() => import("../components/LabProjectsExperience"), { loading: LabLoading });

export default function ProjectsPage() {
  return <LabProjectsExperience />;
}
