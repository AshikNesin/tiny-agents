import { useParams } from "react-router-dom";
import { ConnectionDetail } from "./ConnectionDetail";
import { ConnectionsList } from "./ConnectionsList";
import { ConnectionToolDetail } from "./ConnectionToolDetail";
import { StepUpProvider } from "../../../client/components/vault/StepUp";

export function ConnectionsPage() {
  const { id, tool } = useParams();
  const page =
    id && tool ? (
      <ConnectionToolDetail id={id} tool={tool} />
    ) : id ? (
      <ConnectionDetail id={id} />
    ) : (
      <ConnectionsList />
    );
  return <StepUpProvider>{page}</StepUpProvider>;
}
