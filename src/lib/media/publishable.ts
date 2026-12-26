import path from "node:path";
import { mutate } from "../db";
import { adminClient, hasServiceRole, isSupabaseConfigured } from "../supabase/client";
import type { MediaAsset } from "../types";
import { BUCKET, STORAGE_SRC_PREFIX, isStorageSrc, resolveSrc } from "./store";

/**
 * Turn a library item into an address a network can fetch.
 *
 * Uploads live in private storage, so the network is given a link that works
 * for six hours: long enough for a slow video, useless afterwards. Photos go
 * out as JPEG because Instagram accepts nothing else.
 */
const LINK_SECONDS = 6 * 3600;

export function publicMediaUrl(pathOrUrl: string): string | null {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  for (const raw of [process.env.PUBLIC_BASE_URL, process.env.NEXT_PUBLIC_APP_URL]) {
    const base = raw?.trim().replace(/\/+$/, "");
    if (base && /^https?:\/\//i.test(base) && !/\/\/(localhost|127\.|\[::1\])/i.test(base)) {
      return `${base}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
    }
  }
  return null;
}

const canStore = () => isSupabaseConfigured() && hasServiceRole();

/** A JPEG copy of a stored photo, made once and remembered on the library item. */
export async function ensureJpeg(asset: MediaAsset): Promise<string> {
  if (asset.kind !== "image" || asset.renders.jpeg) return asset.renders.jpeg ?? asset.src;
  if (!isStorageSrc(asset.src) || !canStore()) return asset.src;
  const sb = adminClient();
  const key = asset.src.slice(STORAGE_SRC_PREFIX.length);
  const file = await sb.storage.from(BUCKET).download(key);
  if (file.error) throw new Error(`The photo could not be read: ${file.error.message}`);
  const sharp = (await import("sharp")).default;
  const jpeg = await sharp(Buffer.from(await file.data.arrayBuffer()))
    .rotate()
    .resize({ width: 2160, height: 2700, fit: "inside", withoutEnlargement: true })
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: 88 })
    .toBuffer();
  const out = `${key.slice(0, -path.extname(key).length)}.publish.jpg`;
  const up = await sb.storage.from(BUCKET).upload(out, jpeg, { contentType: "image/jpeg", upsert: true });
  if (up.error) throw new Error(`The photo could not be prepared: ${up.error.message}`);
  const src = STORAGE_SRC_PREFIX + out;
  mutate((db) => {
    const row = db.media.find((m) => m.id === asset.id);
    if (row) row.renders = { ...row.renders, jpeg: src };
  });
  return src;
}

/** The best stored version for a shape such as "9:16". */
export async function publishSource(asset: MediaAsset, aspect?: string): Promise<string> {
  if (aspect && asset.renders[aspect]) return asset.renders[aspect];
  if (asset.kind === "image" && !/\.jpe?g(\?|$)/i.test(asset.src)) return ensureJpeg(asset);
  return asset.renders.jpeg ?? asset.src;
}

/** Null when nothing outside this machine could fetch it. */
export async function reachableUrl(src: string): Promise<string | null> {
  if (isStorageSrc(src)) return canStore() ? resolveSrc(adminClient(), src, LINK_SECONDS) : null;
  return publicMediaUrl(src);
}
