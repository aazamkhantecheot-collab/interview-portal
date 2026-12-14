// One-time Google connection for your own Google account: Drive (videos) + Gmail (send invite and OTP emails).
// Usage: npm run drive:auth
// Needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local (see README).
// It opens a sign-in link, then saves GOOGLE_REFRESH_TOKEN and DRIVE_ROOT_FOLDER_ID to .env.local.
import fs from "node:fs";
import http from "node:http";
import { google } from "googleapis";

const ENV = ".env.local";
const env = Object.fromEntries(
  (fs.existsSync(ENV) ? fs.readFileSync(ENV, "utf8") : "")
    .split("\n")
    .filter((l) => l.includes("=") && !l.trim().startsWith("#"))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
);

const clientId = env.GOOGLE_CLIENT_ID;
const clientSecret = env.GOOGLE_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error("Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env.local first (see README, step 2).");
  process.exit(1);
}

const PORT = 53682;
const redirect = `http://127.0.0.1:${PORT}/callback`;
const oauth = new google.auth.OAuth2(clientId, clientSecret, redirect);
const url = oauth.generateAuthUrl({
  access_type: "offline",
  prompt: "consent",
  scope: ["https://www.googleapis.com/auth/drive.file", "https://www.googleapis.com/auth/gmail.send"],
});

function setEnv(key, value) {
  let text = fs.existsSync(ENV) ? fs.readFileSync(ENV, "utf8") : "";
  const re = new RegExp(`^${key}=.*$`, "m");
  text = re.test(text) ? text.replace(re, `${key}=${value}`) : `${text.replace(/\n?$/, "\n")}${key}=${value}\n`;
  fs.writeFileSync(ENV, text);
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, redirect);
  if (u.pathname !== "/callback") return res.end();
  const code = u.searchParams.get("code");
  if (!code) {
    res.end("No code received. Close this tab and run the command again.");
    return;
  }
  try {
    const { tokens } = await oauth.getToken(code);
    if (!tokens.refresh_token) throw new Error("Google did not return a refresh token. Run the command again.");
    oauth.setCredentials(tokens);
    const drive = google.drive({ version: "v3", auth: oauth });
    let folderId = env.DRIVE_ROOT_FOLDER_ID;
    if (!folderId) {
      const made = await drive.files.create({
        requestBody: { name: "Interview Portal", mimeType: "application/vnd.google-apps.folder" },
        fields: "id",
      });
      folderId = made.data.id;
    }
    setEnv("GOOGLE_REFRESH_TOKEN", tokens.refresh_token);
    setEnv("DRIVE_ROOT_FOLDER_ID", folderId);
    const scopes = tokens.scope || "";
    const mail = scopes.includes("gmail.send");
    res.end(mail ? "Google Drive and Gmail connected. You can close this tab." : "Drive connected, but sending email was not allowed. Run the command again and tick the Gmail box.");
    console.log(`\nConnected. Email sending: ${mail ? "allowed" : "NOT allowed (run again and tick the Gmail permission)"}.\nVideos will go to the "Interview Portal" folder in your Drive:\nhttps://drive.google.com/drive/folders/${folderId}\nSaved to ${ENV}. Restart "npm run dev".`);
  } catch (e) {
    res.end(`Failed: ${e.message}`);
    console.error(e.message);
  } finally {
    server.close();
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log("Open this link, sign in with the Google account to use for Drive and for sending emails, and allow both permissions:\n");
  console.log(url);
});
