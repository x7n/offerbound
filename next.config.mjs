const migrationTest = process.env.NEXT_PUBLIC_OFFERBOUND_MIGRATION_TEST === "1";
const staticTest = migrationTest && process.env.OFFERBOUND_MIGRATION_STATIC === "1";

const config = {
  devIndicators: false,
  ...(staticTest && { output: "export", images: { unoptimized: true } }),
};
export default config;
