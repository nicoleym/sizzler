// A clock the editor can stop. The film runs on performance.now(),
// requestAnimationFrame, setTimeout, CSS and Web Animations, and one video.
// This module puts the first three on a virtual timeline, so pausing holds
// every scene exactly where it is, and stepping moves it on one frame. It has
// to be imported before anything from src/, and it only exists in the editor.
//
// The editor's own interface uses `clock.real` so it keeps working while the
// film is held.

const real = {
  now: performance.now.bind(performance),
  raf: window.requestAnimationFrame.bind(window),
  caf: window.cancelAnimationFrame.bind(window),
  setTimeout: window.setTimeout.bind(window),
  clearTimeout: window.clearTimeout.bind(window),
};

let paused = false;
let frozen = 0; // real time at the moment of pausing
let offset = 0; // real time spent paused, less any frames stepped
let nextId = 1e9; // well clear of the browser's own ids
const frames = new Map();
const timers = new Map();
let held = { animations: [], videos: [] };

const now = () => (paused ? frozen : real.now()) - offset;
performance.now = now;

function armFrame(id, entry) {
  entry.realId = real.raf(() => {
    entry.realId = null;
    if (paused) return;
    frames.delete(id);
    entry.callback(now());
  });
}

window.requestAnimationFrame = (callback) => {
  const id = (nextId += 1);
  const entry = { callback, realId: null };
  frames.set(id, entry);
  if (!paused) armFrame(id, entry);
  return id;
};

window.cancelAnimationFrame = (id) => {
  const entry = frames.get(id);
  if (!entry) return real.caf(id);
  if (entry.realId != null) real.caf(entry.realId);
  frames.delete(id);
};

function armTimer(id, entry) {
  entry.realId = real.setTimeout(() => {
    timers.delete(id);
    entry.callback(...entry.args);
  }, Math.max(0, entry.due - now()));
}

window.setTimeout = (callback, delay = 0, ...args) => {
  if (typeof callback !== "function") return real.setTimeout(callback, delay, ...args);
  const id = (nextId += 1);
  const entry = { callback, args, due: now() + (Number(delay) || 0), realId: null };
  timers.set(id, entry);
  if (!paused) armTimer(id, entry);
  return id;
};

window.clearTimeout = (id) => {
  const entry = timers.get(id);
  if (!entry) return real.clearTimeout(id);
  if (entry.realId != null) real.clearTimeout(entry.realId);
  timers.delete(id);
};

/** Hold whatever the browser is animating on its own: CSS, Web Animations, video. */
function holdMedia() {
  document.getAnimations().forEach((animation) => {
    if (animation.playState !== "running") return;
    animation.pause();
    held.animations.push(animation);
  });
  document.querySelectorAll("video").forEach((video) => {
    if (video.paused || video.ended) return;
    video.pause();
    held.videos.push(video);
  });
}

function pause() {
  if (paused) return;
  frozen = real.now();
  paused = true;
  frames.forEach((entry) => {
    if (entry.realId != null) real.caf(entry.realId);
    entry.realId = null;
  });
  timers.forEach((entry) => {
    if (entry.realId != null) real.clearTimeout(entry.realId);
    entry.realId = null;
  });
  holdMedia();
}

function resume() {
  if (!paused) return;
  offset += real.now() - frozen;
  paused = false;
  frames.forEach((entry, id) => armFrame(id, entry));
  timers.forEach((entry, id) => armTimer(id, entry));
  held.animations.forEach((animation) => {
    try {
      animation.play();
    } catch {
      /* it ended or was removed while held */
    }
  });
  held.videos.forEach((video) => video.play().catch(() => {}));
  held = { animations: [], videos: [] };
}

/** While paused, move the film on by one frame. */
function step(ms = 1000 / 30) {
  if (!paused) return;
  offset -= ms;
  held.animations.forEach((animation) => {
    animation.currentTime = (Number(animation.currentTime) || 0) + ms;
  });
  held.videos.forEach((video) => {
    video.currentTime += ms / 1000;
  });
  [...timers]
    .filter(([, entry]) => entry.due <= now())
    .sort((a, b) => a[1].due - b[1].due)
    .forEach(([id, entry]) => {
      timers.delete(id);
      entry.callback(...entry.args);
    });
  [...frames].forEach(([id, entry]) => {
    frames.delete(id);
    entry.callback(now());
  });
  // Anything that frame started is held too, once React has put it on screen.
  holdMedia();
  real.setTimeout(() => paused && holdMedia(), 60);
}

export const clock = {
  real,
  pause,
  resume,
  step,
  /** Flip between paused and playing; returns true when now paused. */
  toggle() {
    if (paused) resume();
    else pause();
    return paused;
  },
  get paused() {
    return paused;
  },
};
