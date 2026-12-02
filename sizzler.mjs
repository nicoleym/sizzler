// Sizzler: a timeline editor for coded product films.
//
//   npm run edit jury        (or: node sizzler.mjs jury)
//
// A film is a folder in films/ with two files:
//
//   film.json   where the film's project lives on disk, and how to shoot its thumbnails
//   film.jsx    the adapter: the film's real player component, its running order,
//               its scenes, and how to tell which scene is on screen
//
// Sizzler serves the editor on one port, loads the film's own source through
// that adapter (so the monitor is the real thing, and reloads when the film's
// code changes), serves the film's public assets, and runs the inbox that
// carries notes from the editor to a Claude Code session.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { createServer } from "vite";
import { inbox } from "./inbox.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const PORT = 5310;

const id = process.argv[2];
const dir = id ? join(here, "films", id) : "";
if (!id || !existsSync(join(dir, "film.json"))) {
  const films = readdirSync(join(here, "films")).filter((name) => existsSync(join(here, "films", name, "film.json")));
  console.error(`Which film? npm run edit <film>\nFilms: ${films.join(", ") || "none yet"}`);
  process.exit(1);
}
const film = JSON.parse(readFileSync(join(dir, "film.json"), "utf8"));
const root = resolve(film.root);

const server = await createServer({
  configFile: false,
  root: here,
  // The film's own static files (images, video, fonts) are served as it expects them.
  publicDir: film.publicDir === false ? false : join(root, film.publicDir ?? "public"),
  cacheDir: join(here, "node_modules", `.vite-${id}`),
  define: { __FILM_ID__: JSON.stringify(id) },
  resolve: {
    alias: { "@film": join(dir, "film.jsx") },
    // The film's code lives in another project; it must share this one's React.
    dedupe: ["react", "react-dom"],
  },
  server: { port: PORT, strictPort: true, fs: { allow: [here, root] } },
  plugins: [react(), inbox({ here, id, dir })],
});
await server.listen();
console.log(`Sizzler is editing ${film.name}: http://localhost:${PORT}/`);
