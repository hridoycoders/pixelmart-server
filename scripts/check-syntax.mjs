import { spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));

function collectJavaScriptFiles(directory) {
  const files = [];
  for (const entry of readdirSync(directory)) {
    const fullPath = join(directory, entry);
    if (statSync(fullPath).isDirectory()) {
      files.push(...collectJavaScriptFiles(fullPath));
    } else if (fullPath.endsWith(".js") || fullPath.endsWith(".mjs")) {
      files.push(fullPath);
    }
  }
  return files;
}

const files = ["src", "scripts"].flatMap((directory) => collectJavaScriptFiles(join(projectRoot, directory)));
let failed = false;

for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], { stdio: "inherit" });
  if (result.status !== 0) {
    failed = true;
    console.error(`Syntax check failed: ${relative(projectRoot, file)}`);
  }
}

if (failed) {
  process.exit(1);
}

console.log(`Syntax check passed for ${files.length} file(s).`);
