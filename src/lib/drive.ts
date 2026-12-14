import { google, type drive_v3 } from "googleapis";
import { Readable } from "node:stream";

/**
 * Google Drive access with the owner's own Google account (OAuth refresh token).
 * Scope is drive.file: the app can only see files and folders it created itself.
 * Set up once with `npm run drive:auth` (see README).
 */
export function driveConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_REFRESH_TOKEN &&
      process.env.DRIVE_ROOT_FOLDER_ID,
  );
}

let client: drive_v3.Drive | null = null;
function drive(): drive_v3.Drive {
  if (!client) {
    const auth = new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET);
    auth.setCredentials({ refresh_token: process.env.GOOGLE_REFRESH_TOKEN });
    client = google.drive({ version: "v3", auth });
  }
  return client;
}

const FOLDER = "application/vnd.google-apps.folder";
const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

async function findOrCreateFolder(name: string, parent: string): Promise<string> {
  const found = await drive().files.list({
    q: `name = '${q(name)}' and '${parent}' in parents and mimeType = '${FOLDER}' and trashed = false`,
    fields: "files(id)",
    pageSize: 1,
  });
  const id = found.data.files?.[0]?.id;
  if (id) return id;
  const made = await drive().files.create({
    requestBody: { name, mimeType: FOLDER, parents: [parent] },
    fields: "id",
  });
  return made.data.id!;
}

/** Interview Portal / <Role> / <Name> (<id>) */
export async function candidateFolder(role: string, name: string, candidateId: number): Promise<string> {
  const root = process.env.DRIVE_ROOT_FOLDER_ID!;
  const roleFolder = await findOrCreateFolder(role, root);
  return findOrCreateFolder(`${name} (#${candidateId})`, roleFolder);
}

export async function uploadToDrive(opts: {
  folderId: string;
  name: string;
  mime: string;
  data: Buffer;
}): Promise<{ id: string; link: string }> {
  const res = await drive().files.create({
    requestBody: { name: opts.name, parents: [opts.folderId] },
    media: { mimeType: opts.mime, body: Readable.from(opts.data) },
    fields: "id, webViewLink",
  });
  return { id: res.data.id!, link: res.data.webViewLink ?? `https://drive.google.com/file/d/${res.data.id}/view` };
}

export async function uploadTextToDrive(folderId: string, name: string, text: string) {
  return uploadToDrive({ folderId, name, mime: "text/plain", data: Buffer.from(text, "utf8") });
}

export async function downloadFromDrive(fileId: string): Promise<Buffer> {
  const res = await drive().files.get({ fileId, alt: "media" }, { responseType: "arraybuffer" });
  return Buffer.from(res.data as ArrayBuffer);
}

/** Moves a file the app made to the Drive trash (it can still be restored from there). */
export async function trashDriveFile(fileId: string) {
  await drive().files.update({ fileId, requestBody: { trashed: true } });
}

export function folderLink(folderId: string) {
  return `https://drive.google.com/drive/folders/${folderId}`;
}

/** Storage of the whole Google account, and the total size of the files this app put in Drive. */
export async function driveStorage(): Promise<{ limit: number | null; used: number; appBytes: number; appFiles: number }> {
  const about = await drive().about.get({ fields: "storageQuota" });
  const q = about.data.storageQuota ?? {};
  let appBytes = 0;
  let appFiles = 0;
  let pageToken: string | undefined;
  do {
    const r = await drive().files.list({ q: "trashed = false", fields: "nextPageToken, files(size)", pageSize: 1000, pageToken });
    for (const f of r.data.files ?? []) {
      appBytes += Number(f.size || 0);
      appFiles += f.size ? 1 : 0;
    }
    pageToken = r.data.nextPageToken ?? undefined;
  } while (pageToken);
  return { limit: q.limit ? Number(q.limit) : null, used: Number(q.usage || 0), appBytes, appFiles };
}

/**
 * Streams a Drive file for the dashboard player, passing the browser's Range header through so
 * the video can seek. Used once the local copy has been removed to save disk space.
 */
export async function streamFromDrive(fileId: string, range: string | null) {
  const res = await drive().files.get(
    { fileId, alt: "media" },
    { responseType: "stream", headers: range ? { Range: range } : {}, validateStatus: () => true },
  );
  // Newer Google clients return a fetch Headers object, older ones a plain object.
  const raw = res.headers as unknown as { get?: (k: string) => string | null } & Record<string, string | undefined>;
  const header = (k: string) => (typeof raw.get === "function" ? raw.get(k) : raw[k]) ?? null;
  return {
    status: res.status,
    body: Readable.toWeb(res.data as unknown as Readable) as ReadableStream,
    headers: Object.fromEntries(
      (["content-type", "content-length", "content-range", "accept-ranges"] as const).flatMap((k) => {
        const v = header(k);
        return v ? [[k, v]] : [];
      }),
    ),
  };
}
