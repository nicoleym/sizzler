// Regenerates a film's clip thumbnails:  npm run thumbs jury
// Needs Sizzler running on that film, and Google Chrome. Each scene in the
// film's "shots" is opened alone (?thumb=scene), one at a time so the tab is
// never throttled, and captured a set time after the page has loaded.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const id = process.argv[2];
if (!id) {
  console.error("Which film? npm run thumbs <film>");
  process.exit(1);
}
const film = JSON.parse(readFileSync(join(here, "films", id, "film.json"), "utf8"));
const out = join(here, "films", id, "thumbs");
mkdirSync(out, { recursive: true });
const BASE = "http://localhost:5310/";
const PORT = 9377;

const chrome = spawn(
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), "sizzler-thumbs-"))}`, "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required", "about:blank"],
  { stdio: "ignore" },
);
const sleep = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));

async function capture([scene, at]) {
  const target = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: "PUT" })).json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((open) => socket.addEventListener("open", open, { once: true }));
  let serial = 0;
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const call = (serial += 1);
      const onMessage = (event) => {
        const message = JSON.parse(event.data);
        if (message.id !== call) return;
        socket.removeEventListener("message", onMessage);
        resolve(message.result);
      };
      socket.addEventListener("message", onMessage);
      socket.send(JSON.stringify({ id: call, method, params }));
    });

  await send("Emulation.setDeviceMetricsOverride", { width: film.thumb.width, height: film.thumb.height, deviceScaleFactor: 2, mobile: false });
  await send("Page.enable");
  const loaded = new Promise((done) => {
    socket.addEventListener("message", (event) => {
      if (JSON.parse(event.data).method === "Page.loadEventFired") done();
    });
  });
  await send("Page.navigate", { url: `${BASE}?thumb=${scene}` });
  await loaded;
  await sleep(0.25 + at);
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(join(out, `${scene}.png`), Buffer.from(data, "base64"));
  await send("Page.close");
  socket.close();
  console.log(scene);
}

try {
  for (let tries = 0; tries < 40; tries += 1) {
    try {
      await fetch(`http://127.0.0.1:${PORT}/json/version`);
      break;
    } catch {
      await sleep(0.25);
    }
  }
  for (const shot of Object.entries(film.shots)) await capture(shot);
} finally {
  chrome.kill();
}
