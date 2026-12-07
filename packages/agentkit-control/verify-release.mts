import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { publishedArchive, stageArchive } from "../../src/installer/updates/archive-assets.mts";
import { validateControlRelease } from "./bootstrap.mts";
import packageInfo from "./package.json" with { type: "json" };

export async function verifyBootstrapRelease(tag: string | undefined, ops = { publishedArchive, stageArchive }) {
  if (!tag || !/^v\d+\.\d+\.\d+$/.test(tag) || tag !== `v${packageInfo.version}`) {
    throw new Error(`The stable GitHub tag must match the npm package version (${packageInfo.version}).`);
  }
  const release = await ops.publishedArchive(packageInfo.version);
  const directory = await mkdtemp(join(await realpath(tmpdir()), "agentkit-npm-release-"));
  try {
    validateControlRelease(await ops.stageArchive(release, directory));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  await verifyBootstrapRelease(process.argv[2]);
  console.log("The matching published GitHub archive contains Agentkit Control.");
}
