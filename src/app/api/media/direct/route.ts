import { readBody } from "@/lib/api-body";
import { requirePermission } from "@/lib/auth/session";
import { apiError, apiFail, apiOk } from "@/lib/auth/http";
import { rateLimit } from "@/lib/ops/ratelimit";
import { mutate, read, resolveBrandId } from "@/lib/db";
import { flush } from "@/lib/durable";
import { adminClient } from "@/lib/supabase/client";
import { BUCKET, MAX_BYTES, STORAGE_SRC_PREFIX, detectType, signedUrl, storageKey } from "@/lib/media/store";
import { ensureJpeg } from "@/lib/media/publishable";
import type { MediaAsset } from "@/lib/types";

/**
 * UPLOAD STRAIGHT TO STORAGE
 *
 * The live host refuses request bodies over 4.5 MB, so sending a video through
 * the app could never work there. Instead:
 *   POST { size, ext }  → a one-time address; the browser sends the file to it.
 *   PUT  { key, ... }   → the app checks what arrived and adds it to the library.
 */
export const maxDuration = 60;
const EXTENSIONS = ["mp4", "mov", "webm", "jpg", "jpeg", "png", "webp"];

export async function POST(req: Request) {
  try {
    const session = await requirePermission("marketing.publish");
    const limit = rateLimit(`media:upload:${session.userId}`, { max: 30, windowSeconds: 300, lockoutSeconds: 300 });
    if (!limit.allowed) return apiFail(`Too many uploads. Try again in ${limit.retryAfterSeconds ?? 300} seconds.`, 429);
    const { size, ext } = ((await readBody(req)) as unknown) as { size?: number; ext?: string };
    const e = String(ext ?? "").toLowerCase();
    if (!EXTENSIONS.includes(e)) return apiFail("Upload MP4, MOV, WebM, JPEG, PNG or WebP.", 415);
    if (!(Number(size) > 0) || Number(size) > MAX_BYTES) return apiFail(`Files can be up to ${MAX_BYTES / 1048576} MB.`, 413);
    const key = storageKey(session.orgId, e === "jpeg" ? "jpg" : e);
    const { data, error } = await adminClient().storage.from(BUCKET).createSignedUploadUrl(key);
    if (error || !data) return apiFail("The upload could not be started. Please try again.", 502);
    return apiOk({ key, url: data.signedUrl });
  } catch (e) {
    return apiError(e);
  }
}

export async function PUT(req: Request) {
  try {
    const session = await requirePermission("marketing.publish");
    const input = ((await readBody(req)) as unknown) as { key?: string; filename?: string; width?: number; height?: number; durationSec?: number; projectId?: string };
    const key = String(input.key ?? "");
    // The address was made for this organisation; never adopt anyone else's file.
    if (!/^[\w-]+\/[\w-]+\.\w+$/.test(key) || !key.startsWith(`${session.orgId}/`)) return apiFail("That upload was not found.", 404);
    const src = STORAGE_SRC_PREFIX + key;
    const existing = read().media.find((m) => m.src === src);
    if (existing) return apiOk({ asset: existing });

    const sb = adminClient();
    const url = await signedUrl(sb, key, 300);
    const head = url ? await fetch(url, { headers: { range: "bytes=0-15" }, cache: "no-store" }) : null;
    if (!head?.ok) return apiFail("The file did not arrive. Please upload it again.", 409);
    const type = detectType(Buffer.from(await head.arrayBuffer()).subarray(0, 16));
    if (!type) {
      await sb.storage.from(BUCKET).remove([key]);
      return apiFail("That is not a photo or video we can use. Upload MP4, MOV, WebM, JPEG, PNG or WebP.", 415);
    }
    const size = Number(head.headers.get("content-range")?.split("/")[1]) || 0;
    if (size > MAX_BYTES) {
      await sb.storage.from(BUCKET).remove([key]);
      return apiFail(`Files can be up to ${MAX_BYTES / 1048576} MB.`, 413);
    }
    const whole = (v: unknown) => (Number(v) > 0 && Number(v) < 20000 ? Math.round(Number(v)) : 0);
    const { data: row, error } = await sb
      .from("media_assets")
      .insert({
        org_id: session.orgId, storage_path: key, kind: type.kind, filename: String(input.filename ?? "upload").slice(0, 200),
        mime_type: type.mime, size_bytes: size, width: whole(input.width) || null, height: whole(input.height) || null, uploaded_by: session.userId, tags: [],
        ...(typeof input.projectId === "string" && input.projectId ? { project_id: input.projectId } : {}),
      })
      .select("id, created_at")
      .single();
    if (error || !row) {
      await sb.storage.from(BUCKET).remove([key]);
      return apiFail("The file could not be added to the library. Please try again.", 502);
    }
    const asset: MediaAsset = {
      id: row.id as string, brandId: resolveBrandId(read(), null), kind: type.kind, src,
      width: whole(input.width), height: whole(input.height),
      durationSec: type.kind === "video" && Number(input.durationSec) > 0 ? Math.round(Number(input.durationSec) * 10) / 10 : undefined,
      renders: {}, createdAt: row.created_at as string, tags: [],
    };
    mutate((d) => void d.media.push(asset));
    // Instagram takes JPEG only, and nothing over 8 MB.
    if (type.kind === "image" && (type.ext !== "jpg" || size > 7_500_000)) await ensureJpeg(asset).catch(() => {});
    await flush();
    return apiOk({ asset: { ...asset, url: await signedUrl(sb, key) } });
  } catch (e) {
    return apiError(e);
  }
}
