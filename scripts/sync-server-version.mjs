#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";

const pkgUrl = new URL("../package.json", import.meta.url);
const serverUrl = new URL("../server.json", import.meta.url);

const { version } = JSON.parse(readFileSync(pkgUrl, "utf8"));
if (typeof version !== "string" || version.length === 0) {
  throw new Error(`package.json has no usable version: ${version}`);
}

const server = JSON.parse(readFileSync(serverUrl, "utf8"));
server.version = version;
for (const packageEntry of server.packages ?? []) {
  packageEntry.version = version;
}

writeFileSync(serverUrl, `${JSON.stringify(server, null, 2)}\n`);
console.log(`server.json -> ${version}`);
