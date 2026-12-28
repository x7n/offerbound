import Intake, { type IntakePageProps } from "../Intake";

export default function Openings(props: IntakePageProps) {
  return (
    <>
      <h1 tabIndex={-1}>Openings</h1>
      <Intake navigation={props} setHasDraft={props.setHasDraft} inbox />
    </>
  );
}
