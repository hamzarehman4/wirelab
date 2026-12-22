import dynamic from "next/dynamic";
import LabLoading from "../../../components/LabLoading";

const LabWorkspace = dynamic(() => import("../../../components/LabWorkspace"), { loading: LabLoading });

export default async function ProjectPage({ params }) {
  const { id } = await params;
  return <LabWorkspace key={id} projectId={id} />;
}
