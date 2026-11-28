import { versions } from "node:process";
const version = /^26\.(\d+)\.(\d+)$/.exec(versions.node);
const minor = Number(version?.[1]);
const patch = Number(version?.[2]);
if (!version || minor < 13 || (minor === 13 && patch < 1)) {
    console.error("Agentkit requires Node.js 26.13.1 or a newer Node.js 26 release.");
    process.exitCode = 1;
}
else {
    console.log(JSON.stringify({ node: versions.node }));
}
