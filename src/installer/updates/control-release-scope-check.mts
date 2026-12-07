import { readFileSync } from "node:fs";
import { validReleaseNotesScope } from "./control-releases.mts";

if (!validReleaseNotesScope(readFileSync(0, "utf8"))) {
  console.error("Release notes contain an invalid Agentkit scope marker.");
  process.exitCode = 1;
}
