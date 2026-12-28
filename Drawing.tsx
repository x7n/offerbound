import { Excalidraw, MainMenu } from "@excalidraw/excalidraw";
import { useRef, useState } from "react";
import type { ExcalidrawInitialDataState } from "@excalidraw/excalidraw/types";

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
  const [initial] = useState<ExcalidrawInitialDataState>(() =>
    scene ? { ...JSON.parse(scene), scrollToContent: true } : {},
  );
  const last = useRef(scene);
  return (
    <Excalidraw
      initialData={initial}
      theme="dark"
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
        if (next !== last.current) {
          last.current = next;
          change(next);
        }
      }}
    >
      <MainMenu>
        <MainMenu.DefaultItems.ClearCanvas />
        <MainMenu.DefaultItems.Help />
      </MainMenu>
    </Excalidraw>
  );
}
