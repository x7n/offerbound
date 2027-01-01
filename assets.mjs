import { copyFileSync, cpSync, mkdirSync, rmSync } from "node:fs";

const source = "node_modules/@excalidraw/excalidraw/dist/prod/fonts";
const target = "public/excalidraw/fonts";
// Only the reviewed Excalidraw 0.18.1 font families. See docs/asset-licenses.md.
const families = ["Assistant", "Cascadia", "ComicShanns", "Excalifont", "Lilita", "Nunito", "Virgil", "Xiaolai"];
rmSync(target, { recursive: true, force: true });
for (const family of families) cpSync(`${source}/${family}`, `${target}/${family}`, { recursive: true });

mkdirSync("public/licenses", { recursive: true });
copyFileSync("node_modules/lucide-react/LICENSE", "public/licenses/Lucide.txt");
