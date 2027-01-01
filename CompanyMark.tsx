import Image from "next/image";
import { useState } from "react";
import { normalizeName } from "./NameLookup";
import type { Company } from "./plan";
import styles from "./CompanyMark.module.css";

export default function CompanyMark({ company, large }: { company: Company; large?: boolean }) {
  const [failed, setFailed] = useState<string>();
  const logo = company.logo === failed ? undefined : company.logo;
  return (
    <span aria-hidden="true" className={styles.tile} data-large={large} data-initials={!logo}>
      {logo ? (
        <Image key={logo} src={logo} alt="" width={24} height={24} unoptimized loading="eager"
          onError={() => setFailed(logo)} />
      ) : (
        normalizeName(company.name).split(" ").slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase()
      )}
    </span>
  );
}
