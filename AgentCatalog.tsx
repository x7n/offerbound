import { Braces } from "lucide-react";

const unsupported = [
  "Claude Agent Teams",
  "OpenClaude",
  "Antigravity",
  "Grok",
  "GitHub Copilot",
  "OpenCode",
  "OpenCode Go",
  "Pi",
  "Kimi Code",
  "OpenRouter",
  "Amazon Bedrock",
  "Custom API",
] as const;

export function UnsupportedAgents() {
  return (
    <>
      <h3 id="unsupported-heading">Not supported yet</h3>
      <ul className="unsupported" aria-labelledby="unsupported-heading">
        {unsupported.map((name) => (
          <li key={name}>
            <button type="button" disabled aria-label={name + " · Not supported"}>
              <Braces aria-hidden="true" />{name}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
