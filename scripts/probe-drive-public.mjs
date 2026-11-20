import https from "node:https";
import { writeFileSync } from "node:fs";

const IDS = [
  "1etQDf-_InkLx8m4_AUMnc8xg2O_137St",
  "1VQ6IHTjk5sJYjJckZY1kzeRJAI5d09Od",
  "1zqX6z_sKWHjHyNoMlS_rtkkF6pK_FqVh",
];

function fetchFollow(url, n = 0) {
  return new Promise((resolve, reject) => {
    https
      .get(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        },
      }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && n < 8) {
          const next = res.headers.location.startsWith("http")
            ? res.headers.location
            : new URL(res.headers.location, url).href;
          res.resume();
          return resolve(fetchFollow(next, n + 1));
        }
        let d = "";
        res.on("data", (c) => (d += c));
        res.on("end", () => resolve({ status: res.statusCode, html: d, url }));
      })
      .on("error", reject);
  });
}

function countFolders(html) {
  const re =
    /\["([a-zA-Z0-9_-]{20,})","([^"\\]+)",null,"application\/vnd\.google-apps\.folder"/g;
  const map = new Map();
  let m;
  while ((m = re.exec(html)) !== null) map.set(m[1], m[2]);
  return [...map.entries()].map(([id, name]) => ({ id, name }));
}

for (const id of IDS) {
  const r = await fetchFollow(`https://drive.google.com/drive/folders/${id}?usp=sharing`);
  const signin = /accounts\.google\.com|Sign in/i.test(r.html) && r.html.length < 400000;
  const folders = countFolders(r.html);
  console.log("\n===", id);
  console.log("status", r.status, "len", r.html.length, "signin-ish", signin);
  console.log("folders", folders.length);
  console.log("sample", folders.slice(0, 8));
  writeFileSync(`scratch/drive-${id.slice(0, 8)}.json`, JSON.stringify(folders, null, 2));
}
