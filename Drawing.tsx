import { Excalidraw, MainMenu } from "@excalidraw/excalidraw";
import { useRef, useState } from "react";
import type { ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";
import { useEffectiveAppearance } from "./LocalDate";

Object.assign(window, { EXCALIDRAW_ASSET_PATH: "/excalidraw/" });

export default function Drawing({
  scene,
  locked,
  change,
}: {
  scene: string;
  locked: boolean;
  change: (scene: string) => void;
}) {
  const theme = useEffectiveAppearance();
  const [initial] = useState<ExcalidrawInitialDataState>(() =>
    scene ? { ...JSON.parse(scene), scrollToContent: true } : {},
  );
  // Excalidraw normalizes bindings and property order on restore. Compare
  // element revisions so that opening a diagram is not itself an edit.
  const last = useRef(
    JSON.stringify(
      (initial.elements ?? []).map((e) => [e.id, e.version, e.versionNonce]),
    ),
  );
  return (
    <Excalidraw
      initialData={initial}
      theme={theme}
      viewModeEnabled={locked}
      aiEnabled={false}
      validateEmbeddable={false}
      detectScroll
      UIOptions={{
        tools: { image: false },
        canvasActions: {
          loadScene: false,
          saveToActiveFile: false,
          export: false,
          toggleTheme: false,
        },
      }}
      onChange={(elements, _, files) => {
        if (locked) return;
        const live = elements.filter((e) => !e.isDeleted);
        const revision = JSON.stringify(
          live.map((e) => [e.id, e.version, e.versionNonce]),
        );
        if (last.current === revision) return;
        last.current = revision;
        const images = live.flatMap((e) =>
          e.type === "image" && e.fileId && files[e.fileId]
            ? [[e.fileId, files[e.fileId]]]
            : [],
        );
        const next = live.length
          ? JSON.stringify({
              elements: live,
              files: Object.fromEntries(images),
            })
          : "";
        change(next);
      }}
    >
      <MainMenu>
        <MainMenu.DefaultItems.ClearCanvas />
        <MainMenu.DefaultItems.Help />
      </MainMenu>
    </Excalidraw>
  );
}
