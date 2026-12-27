import Intake, { type IntakeProps } from "../Intake";

export default function Openings(props: IntakeProps) {
  return (
    <>
      <h1 tabIndex={-1}>Openings</h1>
      <Intake navigation={props} inbox />
    </>
  );
}
