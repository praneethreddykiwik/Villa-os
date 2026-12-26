"use client";

/**
 * Send a file straight to storage and add it to the library. Going through the
 * app itself fails on the live host for anything over 4.5 MB.
 */
export interface UploadedMedia {
  id: string; kind: "video" | "image"; width: number; height: number; durationSec?: number; url: string | null;
}

function measure(file: File): Promise<{ width: number; height: number; durationSec?: number }> {
  const none = { width: 0, height: 0 };
  const url = URL.createObjectURL(file);
  return new Promise<{ width: number; height: number; durationSec?: number }>((done) => {
    setTimeout(() => done(none), 8000);
    if (file.type.startsWith("video/")) {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.onloadedmetadata = () => done({ width: v.videoWidth, height: v.videoHeight, durationSec: Number.isFinite(v.duration) ? v.duration : undefined });
      v.onerror = () => done(none);
      v.src = url;
    } else {
      const i = new Image();
      i.onload = () => done({ width: i.naturalWidth, height: i.naturalHeight });
      i.onerror = () => done(none);
      i.src = url;
    }
  }).finally(() => URL.revokeObjectURL(url));
}

async function api<T>(method: string, body: unknown): Promise<T> {
  const res = await fetch("/api/media/direct", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.ok) throw new Error(json.error ?? "The upload failed. Please try again.");
  return json as T;
}

export async function uploadMedia(file: File, onProgress: (percent: number) => void, projectId?: string | null): Promise<UploadedMedia> {
  const size = measure(file);
  const { key, url } = await api<{ key: string; url: string }>("POST", { size: file.size, ext: file.name.split(".").pop() });
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("content-type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error("The upload was refused. Please try again.")));
    xhr.onerror = () => reject(new Error("The connection dropped during the upload. Please try again."));
    xhr.send(file);
  });
  const { asset } = await api<{ asset: UploadedMedia }>("PUT", { key, filename: file.name, projectId, ...(await size) });
  return asset;
}
