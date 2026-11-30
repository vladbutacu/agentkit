import { readFileSync } from "node:fs";

const release = JSON.parse(readFileSync(process.env.AGENTKIT_TEST_RELEASE_METADATA, "utf8"));
globalThis.fetch = async (url) => {
  if (!String(url).endsWith("/releases/latest")) throw new Error("Unexpected release request");
  if (process.env.AGENTKIT_TEST_RELEASE_FAILURE) throw new Error("Injected archive release lookup failure");
  console.log("Checked the archive release");
  return Response.json(release);
};
