import { useWatchResults } from "../Monitoring";
import Intake, { type IntakePageProps } from "../Intake";

export default function Openings(props: IntakePageProps) {
  const { results } = useWatchResults(props);
  return (
    <>
      <h1 tabIndex={-1}>Openings</h1>
      {results}
      <Intake navigation={props} setHasDraft={props.setHasDraft} inbox />
    </>
  );
}
