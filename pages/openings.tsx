import { useWatchResults } from "../Monitoring";
import type { TargetNavigation } from "../readiness";
import Intake from "../Intake";

export default function Openings(props: TargetNavigation) {
  const { results } = useWatchResults(props);
  return (
    <>
      <h1 tabIndex={-1}>Openings</h1>
      {results}
      <Intake navigation={props} inbox />
    </>
  );
}
