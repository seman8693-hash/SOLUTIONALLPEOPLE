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

const firebaseCfgPath = path.join(root, "firebase-applet-config.json");
if (fs.existsSync(firebaseCfgPath)) {
  const rawCfg = JSON.parse(fs.readFileSync(firebaseCfgPath, "utf-8"));
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(
    path.join(distDir, "firebase-applet-config.json"),
    JSON.stringify(
      {
        projectId: String(rawCfg.projectId || ""),
        appId: String(rawCfg.appId || ""),
        apiKey: String(rawCfg.apiKey || ""),
        authDomain: String(rawCfg.authDomain || ""),
        firestoreDatabaseId: String(rawCfg.firestoreDatabaseId || ""),
        storageBucket: String(rawCfg.storageBucket || ""),
        messagingSenderId: String(rawCfg.messagingSenderId || ""),
        measurementId: String(rawCfg.measurementId || ""),
        oAuthClientId: String(rawCfg.oAuthClientId || ""),
      },
      null,
      2
    ),
    "utf-8"
  );
}

const assetsIgnoreSrc = path.join(prebuiltDir, ".assetsignore");
if (fs.existsSync(assetsIgnoreSrc)) {
  fs.copyFileSync(assetsIgnoreSrc, path.join(distDir, ".assetsignore"));
}

execSync(
  "npx esbuild server.ts --bundle --platform=node --format=cjs --outfile=dist/server.cjs --sourcemap --packages=external",
  { stdio: "inherit" }
);

