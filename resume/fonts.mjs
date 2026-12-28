import { copyFileSync, mkdirSync } from "node:fs";

const destination = "public/resume-fonts";
mkdirSync(destination, { recursive: true });
for (const [family, prefix] of [["noto-sans", "NotoSans"], ["noto-sans-sc", "NotoSansSC"]]) {
  const source = "node_modules/@expo-google-fonts/" + family;
  copyFileSync(source + "/LICENSE_FONT", destination + "/" + prefix + ".txt");
  for (const weight of ["400Regular", "700Bold"]) {
    const name = prefix + "_" + weight + ".ttf";
    copyFileSync(source + "/" + weight + "/" + name, destination + "/" + name);
  }
}
