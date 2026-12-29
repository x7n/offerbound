import { Braces } from "lucide-react";

const unsupported = [
  ["Claude Agent Teams", "claude-color"],
  ["OpenClaude"],
  ["Antigravity", "antigravity-color"],
  ["Grok", "grok"],
  ["GitHub Copilot", "githubcopilot"],
  ["OpenCode", "opencode"],
  ["OpenCode Go", "opencode"],
  ["Pi", "pi"],
  ["Kimi Code", "kimi-color"],
  ["OpenRouter", "openrouter"],
  ["Amazon Bedrock", "bedrock-color"],
  ["Custom API"],
] as const;

export function AgentMark({ logo }: { logo?: string }) {
  if (!logo) return <Braces aria-hidden="true" />;
  return (
    <span
      aria-hidden="true"
      className={logo.endsWith("-color") && logo !== "kimi-color" ? "agent-mark" : "agent-mark mono"}
      style={{ backgroundImage: "url(/agents/" + logo + ".png)" }}
    />
  );
}

export function UnsupportedAgents() {
  return (
    <>
      <h3 id="unsupported-heading">Not supported yet</h3>
      <ul className="unsupported" aria-labelledby="unsupported-heading">
        {unsupported.map(([name, logo]) => (
          <li key={name}>
            <button type="button" disabled aria-label={name + " · Not supported"}>
              <AgentMark logo={logo} />{name}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
