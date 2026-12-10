import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { LayoutFile } from "../shared/types.js";

const EXT_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

function sniffImageMime(buf: Buffer): string {
  if (buf[0] === 0x89 && buf[1] === 0x50) return "image/png";
  if (buf[0] === 0xff && buf[1] === 0xd8) return "image/jpeg";
  if (buf.subarray(0, 3).toString() === "GIF") return "image/gif";
  if (/<svg/i.test(buf.subarray(0, 500).toString())) return "image/svg+xml";
  throw new Error("That file doesn't look like an image.");
}

function readImageDimensions(buf: Buffer, mime: string): { w: number; h: number } {
  if (mime === "image/png") return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (mime === "image/gif") return { w: buf.readUInt16LE(6), h: buf.readUInt16LE(8) };
  if (mime === "image/jpeg") {
    for (let i = 2; i < buf.length - 9;) {
      if (buf[i] !== 0xff) break;
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      }
      i += 2 + len;
    }
  } else if (mime === "image/svg+xml") {
    const vb = /viewBox="[\d.\s-]*?([\d.]+)\s+([\d.]+)"/.exec(buf.toString());
    if (vb) return { w: +vb[1], h: +vb[2] };
  }
  return { w: 0, h: 0 };
}

export async function loadImage(src: string, baseDir: string): Promise<LayoutFile & { aspect: number }> {
  let buf: Buffer;
  let mime: string | undefined;
  if (/^data:/.test(src)) {
    const m = /^data:([^;,]+)((?:;[^;,]*)*),(.*)$/s.exec(src);
    if (!m) throw new Error("Bad data: URL.");
    mime = m[1];
    buf = /;base64/i.test(m[2]) ? Buffer.from(m[3], "base64") : Buffer.from(decodeURIComponent(m[3]));
  } else if (/^https?:\/\//.test(src)) {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`Could not download the image (${res.status}).`);
    mime = (res.headers.get("content-type") || "").split(";")[0];
    buf = Buffer.from(await res.arrayBuffer());
  } else {
    const p = path.resolve(baseDir, src.replace(/^~(?=\/)/, process.env.HOME || "~"));
    buf = fs.readFileSync(p);
    mime = EXT_MIME[path.extname(p).toLowerCase()];
  }

  if (buf.length > 4 * 1024 * 1024) throw new Error("That image is over 4 MB; use a smaller one.");
  if (!mime || !mime.startsWith("image/")) mime = sniffImageMime(buf);

  const { w, h } = readImageDimensions(buf, mime);
  const id = crypto.createHash("sha1").update(buf).digest("hex");
  return { id, mimeType: mime, dataURL: `data:${mime};base64,${buf.toString("base64")}`, aspect: w && h ? w / h : 1 };
}
