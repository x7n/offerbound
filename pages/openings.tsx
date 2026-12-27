import Intake from "../Intake";
import type { TargetNavigation } from "../readiness";

export default function Openings(props: TargetNavigation) {
  return (
    <>
      <h1 tabIndex={-1}>Openings</h1>
      <Intake navigation={props} inbox />
    </>
  );
}
