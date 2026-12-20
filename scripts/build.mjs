import fs from "fs";
import path from "path";
import { execSync } from "child_process";

const root = process.cwd();
const srcMain = path.join(root, "src", "main.tsx");
const prebuiltDir = path.join(root, "prebuilt");
const distDir = path.join(root, "dist");

if (fs.existsSync(srcMain)) {
  execSync("npx vite build", { stdio: "inherit" });
} else if (fs.existsSync(path.join(prebuiltDir, "index.html"))) {
  fs.mkdirSync(distDir, { recursive: true });
  fs.cpSync(prebuiltDir, distDir, { recursive: true });
  console.log("Copied recovered frontend bundle from prebuilt/ to dist/.");
} else {
  throw new Error("Neither src/main.tsx nor prebuilt/index.html was found.");
}

execSync(
  "npx esbuild server.ts --bundle --platform=node --format=cjs --outfile=dist/server.cjs --sourcemap --packages=external",
  { stdio: "inherit" }
);
