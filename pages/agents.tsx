import Link from "next/link";
import { Connections } from "../AgentControls";
import type { Workspace } from "../plan";

export default function Agents(workspace: Workspace) {
  return (
    <>
      <span className="caption">Settings</span>
      <h1 tabIndex={-1}>Personal agents</h1>
      <p>
        For optional feedback, run <code>npm run local</code> after building
        Offerbound. Sign in separately with <code>codex login</code> or{" "}
        <code>claude auth login</code>. Never paste credentials here.
      </p>
      <Connections {...workspace} />
      <Link href="/practice">Explore practice without sharing</Link>
    </>
  );
}
