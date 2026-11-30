import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { checkForCachedUpdate } from "./notice.mts";

export function main(args: string[]): void {
  const [repo, marker] = args;
  if (repo && marker) {
    const message = checkForCachedUpdate(repo, marker);
    if (message) console.log(message);
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main(process.argv.slice(2));
