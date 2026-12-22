// The inbox: how a note typed in the editor reaches a Claude Code session,
// and how the result gets back. It runs inside Sizzler's own server, under
// /__inbox, and keeps each film's requests in films/<film>/requests.json.
//
//   POST /__inbox/send      from the editor: { kind, scene, text, timeline, ... }
//   GET  /__inbox/requests  for the editor: recent requests, and whether Claude is polling
//   POST /__inbox/review    from the editor: { id, status: "approved" | "rejected" | "cancelled" }
//   GET  /__inbox/poll      for Claude: new requests and verdicts, one line each;
//                           ?model=<name> says which model is listening, for the editor to show
//   GET  /__inbox/wait      for Claude: the same, but it answers the moment a note is submitted
//                           or judged (or empty after ?for=<seconds>, 600 by default)
//   POST /__inbox/status    for Claude: { id, status: "working" | "ready" | "done", reply, scene }
//
// "Not right" (rejected) takes the change back out of the film's code, using
// what undo.sh recorded for that request.
import { execFile } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** How long a request may sit read but not started before it is handed out again. */
const REDELIVER = 90 * 1000;

export function inbox({ here, id, dir }) {
  const file = join(dir, "requests.json");
  const items = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
  let lastPoll = 0;
  let model = null;
  /** Sessions holding /wait open: each is answered as soon as there is something to say. */
  const waiters = new Set();
  const wake = () => [...waiters].forEach((answer) => answer());
  const save = () => writeFileSync(file, JSON.stringify(items, null, 2));

  const read = (req) =>
    new Promise((done, fail) => {
      let text = "";
      req.on("data", (chunk) => {
        text += chunk;
        if (text.length > 200000) fail(new Error("too large"));
      });
      req.on("end", () => {
        try {
          done(JSON.parse(text || "{}"));
        } catch (error) {
          fail(error);
        }
      });
    });

  const undo = (request) =>
    new Promise((done) => {
      if (!existsSync(join(dir, ".undo", String(request)))) return done({ undone: false, why: "no record of what it changed" });
      execFile("sh", [join(here, "undo.sh"), id, "revert", String(request)], (error, stdout, stderr) =>
        done(error ? { undone: false, why: (stderr || error.message).trim().slice(0, 300) } : { undone: true }),
      );
    });

  /** What a listening session has not been told yet: new requests and verdicts, one line each. */
  const news = () => {
    // A request that was read but never taken up (the session that read it ended, or
    // changed model) goes out again, so it cannot be lost by one dropped read.
    const dropped = (item) => item.delivered && Date.now() - (Date.parse(item.deliveredAt) || 0) > REDELIVER;
    const fresh = items.filter((item) => item.status === "sent" && (!item.delivered || dropped(item)));
    const again = new Set(fresh.filter((item) => item.delivered).map((item) => item.id));
    fresh.forEach((item) => {
      item.delivered = true;
      item.deliveredAt = new Date().toISOString();
    });
    const reviewed = items.filter((item) => item.reviewed && !item.reviewTold);
    reviewed.forEach((item) => {
      item.reviewTold = true;
    });
    if (fresh.length || reviewed.length) save();
    return [
      ...fresh.map(
        (item) =>
          `REQUEST #${item.id}${again.has(item.id) ? " (again: not started since it was last read)" : ""} ${item.kind}${item.scene ? ` on ${item.scene}` : ""}: ${JSON.stringify(item.text)}`,
      ),
      ...reviewed.map(
        (item) =>
          `REVIEW #${item.id} ${item.status}${item.status === "rejected" ? (item.undone ? " (change undone automatically)" : ` (NOT undone: ${item.why})`) : ""}`,
      ),
    ]
      .map((line) => `${line}\n`)
      .join("");
  };

  const handle = async (req, res) => {
    const origin = req.headers.origin;
    // The editor page is served from this same server; nothing else may add or judge requests.
    const fromEditor = Boolean(origin) && new URL(origin).host === req.headers.host;
    const json = (code, data) => {
      res.writeHead(code, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };
    const find = (wanted) => items.find((each) => each.id === Number(wanted));
    const path = req.url.split("?")[0];

    try {
      if (req.method === "GET" && path === "/requests") {
        json(200, { listening: waiters.size > 0 || Date.now() - lastPoll < 6000, model, items: items.slice(-20) });
      } else if (req.method === "POST" && path === "/send") {
        if (!fromEditor) return json(403, { error: "editor only" });
        const sent = await read(req);
        const item = {
          id: items.reduce((max, each) => Math.max(max, each.id), 0) + 1,
          at: new Date().toISOString(),
          status: "sent",
          delivered: false,
          kind: String(sent.kind || "note"),
          scene: sent.scene ? String(sent.scene) : null,
          text: String(sent.text || ""),
          timeline: sent.timeline,
          bin: sent.bin,
        };
        items.push(item);
        save();
        json(200, item);
        wake();
      } else if (req.method === "POST" && path === "/review") {
        if (!fromEditor) return json(403, { error: "editor only" });
        const change = await read(req);
        const item = find(change.id);
        if (!item) return json(404, { error: "no such request" });
        item.status = ["approved", "rejected", "cancelled"].includes(change.status) ? change.status : "rejected";
        item.reviewed = true;
        if (item.status === "rejected") Object.assign(item, await undo(item.id));
        save();
        json(200, item);
        wake();
      } else if (req.method === "GET" && (path === "/poll" || path === "/wait")) {
        const query = new URLSearchParams(req.url.split("?")[1] ?? "");
        lastPoll = Date.now();
        model = query.get("model")?.trim().slice(0, 40) || null;
        const answer = (text) => {
          res.writeHead(200, { "Content-Type": "text/plain" });
          res.end(text);
        };
        const now = news();
        if (now || path === "/poll") return answer(now);
        // Nothing yet: hold the line until a note is submitted or judged.
        const limit = Math.max(1, Math.min(3600, Number(query.get("for")) || 600)) * 1000;
        const finish = () => {
          clearTimeout(timer);
          waiters.delete(finish);
          lastPoll = Date.now();
          if (!res.writableEnded) answer(news());
        };
        const timer = setTimeout(finish, limit);
        waiters.add(finish);
        req.on("close", () => {
          clearTimeout(timer);
          waiters.delete(finish);
        });
      } else if (req.method === "POST" && path === "/status") {
        if (origin) return json(403, { error: "not from a page" });
        const change = await read(req);
        const item = find(change.id);
        if (!item) return json(404, { error: "no such request" });
        item.status = String(change.status || item.status);
        if (change.reply != null) item.reply = String(change.reply);
        // A change can move a request, e.g. onto a scene it created.
        if (change.scene != null) item.scene = String(change.scene);
        save();
        json(200, item);
      } else {
        json(404, { error: "not found" });
      }
    } catch (error) {
      json(400, { error: String(error.message || error) });
    }
  };

  return {
    name: "sizzler-inbox",
    configureServer(server) {
      server.middlewares.use("/__inbox", handle);
    },
  };
}
