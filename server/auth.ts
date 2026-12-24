import crypto from "crypto";
import fs from "fs";
import path from "path";
import type express from "express";

export const CEO_EMAIL = "seman8693@gmail.com";

interface CachedCerts {
  certs: Record<string, string>;
  expiresAt: number;
}

let cachedCerts: CachedCerts = { certs: {}, expiresAt: 0 };

function getFirebaseProjectId(): string {
  try {
    const cfgPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf-8"));
      if (cfg?.projectId) return String(cfg.projectId);
    }
  } catch {
    // ignore read error
  }
  return "continual-cascade-5vdqx";
}

function base64UrlDecode(input: string): Buffer {
  let str = input.replace(/-/g, "+").replace(/_/g, "/");
  while (str.length % 4 !== 0) str += "=";
  return Buffer.from(str, "base64");
}

async function getGoogleCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts.expiresAt > now && Object.keys(cachedCerts.certs).length > 0) {
    return cachedCerts.certs;
  }
  const resp = await fetch(
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
  );
  if (!resp.ok) {
    throw new Error(`Gagal mengambil sertifikat publik Google (${resp.status}).`);
  }
  const cc = String(resp.headers.get("cache-control") || "");
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1000 : 3600 * 1000;
  const certs = (await resp.json()) as Record<string, string>;
  cachedCerts = { certs, expiresAt: now + ttlMs };
  return certs;
}

export interface VerifiedCeoUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  role: "CEO";
}

export async function verifyFirebaseCeoToken(idTokenRaw: string): Promise<VerifiedCeoUser> {
  const token = String(idTokenRaw || "").trim();
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Format token autentikasi tidak valid.");
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString("utf-8"));
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf-8"));

  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Algoritma atau key ID token tidak didukung.");
  }

  const certs = await getGoogleCerts();
  let certPem = certs[String(header.kid)];
  if (!certPem) {
    cachedCerts.expiresAt = 0;
    const fresh = await getGoogleCerts();
    certPem = fresh[String(header.kid)];
  }
  if (!certPem) {
    throw new Error("Kunci tanda tangan token Firebase tidak ditemukan.");
  }

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const sigBuf = base64UrlDecode(sigB64);
  const validSig = verifier.verify(certPem, sigBuf);
  if (!validSig) {
    throw new Error("Tanda tangan token Firebase tidak sah.");
  }

  const projectId = getFirebaseProjectId();
  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
    throw new Error("Sesi login Google CEO telah berakhir. Silakan login ulang.");
  }
  if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) {
    throw new Error("Timestamp token tidak valid.");
  }
  if (payload.aud !== projectId) {
    throw new Error("Audience token tidak sesuai dengan project Firebase SOLAP.");
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error("Issuer token tidak sesuai.");
  }
  if (!payload.sub || typeof payload.sub !== "string" || payload.sub.length > 128) {
    throw new Error("Subject UID tidak valid.");
  }

  const email = String(payload.email || "").trim().toLowerCase();
  const emailVerified = payload.email_verified === true;
  if (!emailVerified || email !== CEO_EMAIL) {
    throw new Error("Akses ditolak: hanya akun Google CEO terverifikasi yang diizinkan.");
  }

  return {
    uid: payload.sub,
    email,
    emailVerified: true,
    name: String(payload.name || "CEO Solution All People"),
    role: "CEO",
  };
}

export function extractBearerToken(req: express.Request): string {
  const authHeader = String(req.headers.authorization || "");
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  return "";
}

export async function requireCeoAuth(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      return res.status(401).json({
        error: "Autentikasi CEO diperlukan. Silakan login dengan akun Google CEO (seman8693@gmail.com).",
      });
    }
    const ceoUser = await verifyFirebaseCeoToken(token);
    (req as any).ceoUser = ceoUser;
    next();
  } catch (err: any) {
    return res.status(401).json({
      error: err?.message || "Sesi CEO tidak valid atau kedaluwarsa.",
    });
  }
}

export async function optionalCeoAuth(req: express.Request): Promise<VerifiedCeoUser | null> {
  try {
    const token = extractBearerToken(req);
    if (!token) return null;
    return await verifyFirebaseCeoToken(token);
  } catch {
    return null;
  }
}
