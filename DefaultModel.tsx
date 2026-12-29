import Link from "next/link";
import { profileLabel, type Receipt } from "./agents";

export function DefaultModel({ model }: { model?: Receipt }) {
  return (
    <p>
      {model ? (
        <>Default model · {profileLabel(model.provider, model.profileName === model.engine ? undefined : model.profileName)} · {model.engine}.{" "}
          <Link href="/agents">Change in Settings</Link>
        </>
      ) : (
        <>Choose a tested default model in <Link href="/agents">Settings</Link> to share. Nothing is sent.</>
      )}
    </p>
  );
}
