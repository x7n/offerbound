import { shippedProcessRunbook } from "../local/processRunbook";
import { Runbooks } from "../resume/Runbooks";
import { AgentUsage } from "../AgentUsage";
import dynamic from "next/dynamic";
import { Backup } from "../backup/Backup";
import Link from "next/link";
import { Connections, type Agent } from "../AgentControls";
import { General } from "../LocalDate";
import type { Workspace } from "../plan";

const TargetMigration = process.env.NEXT_PUBLIC_OFFERBOUND_MIGRATION_TEST === "1"
  ? dynamic(() => import("../migration/TargetMigration").then(module => module.TargetMigration))
  : undefined;

export function getStaticProps() {
  return { props: { interviewDefault: shippedProcessRunbook().markdown } };
}

export default function Settings({
  interviewDefault,
  plan,
  isCurrent,
  publish,
  save,
  agent,
}: Workspace & { agent: Agent; interviewDefault: string }) {
  return (
    <div className="settings">
      <h1 tabIndex={-1}>Settings</h1>
      <div className="stack">
        <section className="panel" aria-labelledby="agents-title">
          <Connections plan={plan} save={save} agent={agent} />
        </section>
        <AgentUsage plan={plan}>
          <Runbooks plan={plan} save={save} interviewDefault={interviewDefault} />
          <General />
          <Backup plan={plan} save={save} isCurrent={isCurrent} publish={publish} />
          {TargetMigration && <TargetMigration />}
        </AgentUsage>
      </div>
      <Link href="/practice">Explore practice without sharing</Link>
    </div>
  );
}
