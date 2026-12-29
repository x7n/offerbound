import { Backup } from "../backup/Backup";
import Link from "next/link";
import { Connections, AgentStatus, type Agent } from "../AgentControls";
import { General } from "../LocalDate";
import type { Workspace } from "../plan";

export default function Settings({
  plan,
  isCurrent,
  save,
  agent,
}: Workspace & { agent: Agent }) {
  return (
    <>
      <h1 tabIndex={-1}>Settings</h1>
      <div className="stack">
        <section className="panel">
          <h2>Personal agents</h2>
          <p>
            Choose a default for new assessments or switch connections and
            engines before sharing.
          </p>
          <details>
            <summary>Set up a local agent</summary>
            After building Offerbound, run <code>npm run local</code>. Sign in
            separately with <code>codex login</code> or{" "}
            <code>claude auth login</code>. Never paste credentials here.
          </details>
          <Connections plan={plan} save={save} agent={agent} />
          <AgentStatus agent={agent} />
        </section>
        <Backup plan={plan} save={save} isCurrent={isCurrent} />
        <General />
      </div>
      <Link href="/practice">Explore practice without sharing</Link>
    </>
  );
}
