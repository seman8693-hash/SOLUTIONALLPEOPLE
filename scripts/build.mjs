import fs from "fs";
import path from "path";
import crypto from "crypto";
import { execSync } from "child_process";

const root = process.cwd();
const srcMain = path.join(root, "src", "main.tsx");
const prebuiltDir = path.join(root, "prebuilt");
const distDir = path.join(root, "dist");

function fileHash(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex").slice(0, 10);
}

if (fs.existsSync(srcMain)) {
  execSync("npx vite build", { stdio: "inherit" });
} else if (fs.existsSync(path.join(prebuiltDir, "index.html"))) {
  const companyEntry = path.join(root, "src", "company", "mount.tsx");
  if (fs.existsSync(companyEntry)) {
    execSync(
      "npx esbuild src/company/mount.tsx --bundle --format=esm --jsx=automatic --minify --outfile=prebuilt/assets/solap-company.js",
      { stdio: "inherit" }
    );
  }

  fs.mkdirSync(distDir, { recursive: true });
  fs.cpSync(prebuiltDir, distDir, { recursive: true, force: true });

  // Inject content-hash query strings so Cloudflare CDN and browsers never serve stale JS/CSS after deploy
  const distHtmlPath = path.join(distDir, "index.html");
  let html = fs.readFileSync(distHtmlPath, "utf-8");
  const versionTargets = [
    "/firebase-cloud.js",
    "/assets/index-DpZDASEv.js",
    "/assets/index-Cd-880RH.css",
    "/assets/solap-company.js",
    "/assets/solap-company.css",
  ];
  for (const relUrl of versionTargets) {
    const absPath = path.join(distDir, relUrl.replace(/^\//, ""));
    if (fs.existsSync(absPath)) {
      const hash = fileHash(absPath);
      const escaped = relUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(src|href)="${escaped}(\\?v=[^"]*)?"`, "g");
      html = html.replace(re, `$1="${relUrl}?v=${hash}"`);
    }
  }
  fs.writeFileSync(distHtmlPath, html, "utf-8");
  const aistudioSrcDir = path.join(root, "public", "assets", "aistudio");
  if (fs.existsSync(aistudioSrcDir)) {
    const aistudioDestDir = path.join(distDir, "assets", "aistudio");
    fs.mkdirSync(aistudioDestDir, { recursive: true });
    for (const fileName of ["image_066562d1.png", "image_5c3c8f0a.png", "image_947db95c.png"]) {
      const srcFile = path.join(aistudioSrcDir, fileName);
      if (fs.existsSync(srcFile)) {
        fs.copyFileSync(srcFile, path.join(aistudioDestDir, fileName));
      }
    }
  }
  console.log("Copied recovered frontend bundle from prebuilt/ to dist/ with content-hash cache busting.");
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

