import fs from "node:fs";
import { Readable } from "node:stream";
import { recordingPath } from "@/lib/attempts";
import { isAdmin, unauthorized } from "@/lib/auth";
import { getAttempt } from "@/lib/db";
import { driveConfigured, streamFromDrive } from "@/lib/drive";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Streams a test recording to the dashboard player (supports seeking): from this computer while
 * the local copy exists, otherwise from Google Drive (the local copy is removed after upload).
 */
export async function GET(req: Request, { params }: Ctx) {
  if (!(await isAdmin())) return unauthorized();
  const a = getAttempt(Number((await params).id));
  if (!a?.rec_file) return new Response("Not found", { status: 404 });
  const mime = a.rec_mime ?? "video/webm";
  const rangeHeader = req.headers.get("range");
  const file = recordingPath(a.rec_file);

  if (!fs.existsSync(file)) {
    if (!a.drive_file_id || !driveConfigured()) return new Response("Recording not available", { status: 404 });
    try {
      const d = await streamFromDrive(a.drive_file_id, rangeHeader);
      if (d.status >= 400) return new Response("Recording not available in Drive", { status: 502 });
      return new Response(d.body, { status: d.status, headers: { ...d.headers, "content-type": mime, "accept-ranges": "bytes" } });
    } catch {
      return new Response("Could not reach Google Drive", { status: 502 });
    }
  }

  const size = fs.statSync(file).size;
  const range = rangeHeader?.match(/bytes=(\d*)-(\d*)/);
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const stream = Readable.toWeb(fs.createReadStream(file, { start, end })) as ReadableStream;
    return new Response(stream, {
      status: 206,
      headers: { "Content-Type": mime, "Content-Length": String(end - start + 1), "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes" },
    });
  }
  const stream = Readable.toWeb(fs.createReadStream(file)) as ReadableStream;
  return new Response(stream, { headers: { "Content-Type": mime, "Content-Length": String(size), "Accept-Ranges": "bytes" } });
}
