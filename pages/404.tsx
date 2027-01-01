import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <h1 tabIndex={-1}>Page unavailable</h1>
      <p>Check the address, or pick a section to keep going.</p>
      <Link href="/">Go to Today</Link>
    </>
  );
}
