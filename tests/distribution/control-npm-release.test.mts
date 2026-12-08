import assert from "node:assert/strict";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

const root = new URL("../../", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, root), "utf8");
const bootstrap = "packages/agentkit-control/package.json";

test("the public bootstrap version follows the operational release", () => {
  const pkg = JSON.parse(read(bootstrap));
  const manifest = JSON.parse(read(".release-please-manifest.json"));
  const config = JSON.parse(read("release-please-config.json"));
  assert.equal(pkg.name, "@vladbutacu/agentkit-control");
  assert.notEqual(pkg.private, true);
  assert.equal(pkg.version, manifest["."]);
  assert.equal(pkg.repository.url, "git+https://github.com/vladbutacu/agentkit.git");
  assert.deepEqual(pkg.publishConfig, { access: "public", registry: "https://registry.npmjs.org/" });
  assert.ok(config.packages["."]["extra-files"].some((entry: { path: string; jsonpath: string }) =>
    entry.path === bootstrap && entry.jsonpath === "$.version"));
});

test("the release dispatches npm publication only after publishing the archive", () => {
  const workflow = read(".github/workflows/release.yml").replaceAll("\r\n", "\n");
  assert.match(workflow, /\n  dispatch-npm:\n    needs: \[release-please, attach-package\]\n    if: needs\.release-please\.outputs\.created == 'true'\n/);
  assert.match(workflow, /\n          RELEASE_TAG: \$\{\{ needs\.release-please\.outputs\.tag \}\}\n        run: gh workflow run publish-npm\.yml --ref main --raw-field release-tag="\$RELEASE_TAG"/);
});

test("npm publication requires a verified archive before OIDC publish", () => {
  const workflow = read(".github/workflows/publish-npm.yml").replaceAll("\r\n", "\n");
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /id-token: write/);
  assert.doesNotMatch(workflow, /NPM_TOKEN|NODE_AUTH_TOKEN/);
  assert.ok(workflow.indexOf("verify-release.mts") >= 0);
  assert.ok(workflow.indexOf("verify-release.mts") < workflow.indexOf("npm publish"));
});

test("npm release preflight rejects a mismatched tag and an archive without Control", async () => {
  const { verifyBootstrapRelease } = await import("../../packages/agentkit-control/verify-release.mts");
  const { version } = JSON.parse(read(bootstrap));
  let requestedVersion: string | undefined;
  let includesControl = false;
  const ops = {
    publishedArchive: async (target: string) => {
      requestedVersion = target;
      return { version: target, digest: "a".repeat(64), size: 12 };
    },
    stageArchive: async (_release: unknown, directory: string) => {
      for (const file of [".node-version", "hooks/telemetry/dashboard.mjs", ...(includesControl ? ["hooks/runtime/control-service.mjs"] : [])]) {
        const path = join(directory, file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, file === ".node-version" ? process.versions.node + "\n" : "// fixture\n");
      }
      return directory;
    },
  };
  await assert.rejects(verifyBootstrapRelease("v999.0.0", ops), /must match/);
  assert.equal(requestedVersion, undefined);
  await assert.rejects(verifyBootstrapRelease(`v${version}`, ops), /has no Agentkit Control service/);
  assert.equal(requestedVersion, version);
  includesControl = true;
  await verifyBootstrapRelease(`v${version}`, ops);
});
