import https from "node:https";
import http from "node:http";
import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { chromium } from "@playwright/test";

const FOLDER_ID = "1etQDf-_InkLx8m4_AUMnc8xg2O_137St";

function fetchFollow(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith("http://") ? http : https;
    lib
      .get(url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
      }, (res) => {
        if (
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirects < 8
        ) {
          const next = res.headers.location.startsWith("http")
            ? res.headers.location
            : new URL(res.headers.location, url).href;
          res.resume();
          return resolve(fetchFollow(next, redirects + 1));
        }
        let data = "";
        res.on("data", (c) => (data += c));
        res.on("end", () =>
          resolve({ status: res.statusCode, html: data, finalUrl: url }),
        );
      })
      .on("error", reject);
  });
}

function deepExtract(html) {
  const folderMap = new Map();
  const fileMap = new Map();

  const folderRegex =
    /aria-label="([^"\n]+?)\s+(?:Shared folder|Google Drive Folder|folder)"[^>]*ssk='5:[^:]*:([a-zA-Z0-9_-]+)/gi;
  let m;
  while ((m = folderRegex.exec(html)) !== null) {
    folderMap.set(m[2].split("-")[0], {
      id: m[2].split("-")[0],
      name: m[1].trim(),
    });
  }

  const scriptRegex = /<script[^>]*>([\s\S]*?)<\/script>/gi;
  let sm;
  while ((sm = scriptRegex.exec(html)) !== null) {
    const script = sm[1];
    const arrayRegex =
      /\["([a-zA-Z0-9_-]{20,})","([^"\\]+)",null,"application\/vnd\.google-apps\.folder"/g;
    let am;
    while ((am = arrayRegex.exec(script)) !== null) {
      folderMap.set(am[1], { id: am[1], name: am[2] });
    }
    const arrayRegex2 =
      /\["([^"\\]+)","([a-zA-Z0-9_-]{20,})"[^\]]*"application\/vnd\.google-apps\.folder"/g;
    let am2;
    while ((am2 = arrayRegex2.exec(script)) !== null) {
      folderMap.set(am2[2], { id: am2[2], name: am2[1] });
    }
    const imgRegex =
      /\["([a-zA-Z0-9_-]{20,})","([^"\\]+)",null,"image\/(?:jpeg|png|webp|heic)"/g;
    let im;
    while ((im = imgRegex.exec(script)) !== null) {
      fileMap.set(im[1], { id: im[1], name: im[2] });
    }
  }

  // Generic: any ["id","name"...] near folder mime
  const loose =
    /\["([a-zA-Z0-9_-]{25,})","([^"\\]{2,80})"[^\]]{0,200}application\/vnd\.google-apps\.folder/g;
  let lm;
  while ((lm = loose.exec(html)) !== null) {
    folderMap.set(lm[1], { id: lm[1], name: lm[2] });
  }

  return {
    folders: [...folderMap.values()],
    files: [...fileMap.values()],
  };
}

console.log("--- HTTP follow ---");
const httpRes = await fetchFollow(
  `https://drive.google.com/drive/folders/${FOLDER_ID}?usp=sharing`,
);
console.log("status", httpRes.status, "len", httpRes.html.length, "url", httpRes.finalUrl);
console.log(
  "signin?",
  /Sign in to continue|accounts\.google\.com\/v3\/signin|ServiceLogin/i.test(
    httpRes.html,
  ),
);
const httpExtract = deepExtract(httpRes.html);
console.log("HTTP folders", httpExtract.folders.length, "files", httpExtract.files.length);

console.log("\n--- Playwright Edge ---");
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage();
await page.goto(
  `https://drive.google.com/drive/folders/${FOLDER_ID}?usp=sharing`,
  { waitUntil: "domcontentloaded", timeout: 60000 },
);
await page.waitForTimeout(4000);
const title = await page.title();
const url = page.url();
console.log("title", title);
console.log("url", url);

const found = new Map();
for (let i = 0; i < 40; i++) {
  const items = await page.evaluate(() => {
    const out = [];
    document.querySelectorAll("[data-id]").forEach((el) => {
      const id = el.getAttribute("data-id");
      const text = (el.innerText || el.getAttribute("aria-label") || "").trim();
      if (id && text) out.push({ id, text });
    });
    return out;
  });
  for (const it of items) {
    if (!found.has(it.id)) found.set(it.id, it.text);
  }
  await page.keyboard.press("PageDown");
  await page.waitForTimeout(350);
}
await browser.close();

const results = [...found.entries()].map(([id, rawText]) => {
  const firstLine = rawText.split("\n")[0].trim();
  const m = rawText.match(/[A-Za-z]{2,4}\s*[-]?\s*[0-9]{2,4}/);
  const plate = m ? m[0].replace(/[^a-zA-Z0-9]/g, "").toUpperCase() : "";
  return { id, name: firstLine, plate, rawText: rawText.slice(0, 200) };
});

console.log("Playwright items", results.length);
console.log("sample", results.slice(0, 25));

if (!existsSync("scratch")) mkdirSync("scratch");
writeFileSync("scratch/drive-target-folders.json", JSON.stringify(results, null, 2));
writeFileSync("scratch/drive-probe.html", httpRes.html.slice(0, 300000));
