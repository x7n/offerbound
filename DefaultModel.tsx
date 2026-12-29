import Link from "next/link";
import { profileLabel, type Receipt } from "./agents";

export function DefaultModel({ model, compact }: { model?: Receipt; compact?: boolean }) {
  return (
    <p>
      {model ? (
        <>Default model · {profileLabel(model.provider, model.profileName === model.engine ? undefined : model.profileName)} · {model.engine}.{" "}
          <Link href="/agents" aria-label="Change in Settings">
            {compact ? "Settings" : "Change in Settings"}
          </Link>
        </>
      ) : (
        <>Choose a tested default model in <Link href="/agents">Settings</Link> to share. Nothing is sent.</>
      )}
    </p>
  );
}
