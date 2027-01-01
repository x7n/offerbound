import Image from "next/image";
import { useState } from "react";
import { normalizeName } from "./NameLookup";
import type { Company } from "./plan";
import styles from "./CompanyMark.module.css";

// Files in public/logos. See docs/company-logos.md before adding one.
// "light" or "dark" names the tile where the brand color has less than 3:1
// contrast, so the mark is drawn in black or white there instead.
const marks = new Map<string, "light" | "dark" | undefined>([
  ["airbnb", undefined],
  ["amd", undefined],
  ["anthropic", "dark"],
  ["apple", "dark"],
  ["asana", "light"],
  ["atlassian", "dark"],
  ["cisco", "light"],
  ["cloudflare", "light"],
  ["coinbase", "dark"],
  ["databricks", undefined],
  ["datadog", "dark"],
  ["doordash", undefined],
  ["dropbox", undefined],
  ["figma", undefined],
  ["github", "dark"],
  ["google", undefined],
  ["hubspot", "light"],
  ["instacart", "light"],
  ["intuit", undefined],
  ["linear", undefined],
  ["lyft", undefined],
  ["meta", undefined],
  ["mongodb", undefined],
  ["netflix", undefined],
  ["notion", "dark"],
  ["nvidia", "light"],
  ["palantir", "dark"],
  ["pinterest", "dark"],
  ["reddit", undefined],
  ["roblox", "dark"],
  ["shopify", "light"],
  ["snowflake", "light"],
  ["square", "dark"],
  ["stripe", undefined],
  ["uber", "dark"],
  ["vercel", "dark"],
  ["zoom", undefined],
]);

// Thin wordmarks fill more of the tile to stay readable at 32 px.
const wordmarks = new Set(["amd", "coinbase", "intuit", "uber", "zoom"]);

function companyLogo({ name, logo }: Pick<Company, "name" | "logo">, bundled?: string | null) {
  if (logo) return { src: logo, wide: false };
  // Match the whole name only, so "Airbnb Labs" never borrows Airbnb's mark.
  const key = bundled === undefined ? normalizeName(name).toLowerCase() : bundled ?? "";
  if (marks.has(key)) return { src: "/logos/" + key + ".svg", plain: marks.get(key), wide: wordmarks.has(key) };
}

export default function CompanyMark({ company, large, bundled }: {
  company: Pick<Company, "name" | "logo">; large?: boolean; bundled?: string | null;
}) {
  const [failed, setFailed] = useState<string>();
  const found = companyLogo(company, bundled);
  const logo = found?.src === failed ? undefined : found;
  return (
    <span aria-hidden="true" className={styles.tile} data-large={large} data-initials={!logo}>
      {logo ? (
        <Image key={logo.src} src={logo.src} alt="" width={24} height={24} unoptimized loading="eager"
          data-plain={logo.plain} data-wide={logo.wide} onError={() => setFailed(logo.src)} />
      ) : (
        normalizeName(company.name).split(" ").slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase()
      )}
    </span>
  );
}
