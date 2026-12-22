import { clock } from "./clock.js"; // first: it puts the film on a clock that can be paused
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import film from "@film";
import "./editor.css";
import "./dictate.js"; // hold Space in a note to dictate it

// Sizzler's editor. The monitor is the film's real player (see the adapter in
// films/<film>/film.jsx). The film's running order is an array the player
// reads, so the editor rewrites that array in place and remounts the player:
// what plays here is what the film itself would play. Nothing in the film's
// project is changed by the editor.
//
// Notes go straight to Claude: pressing Enter posts the note to the inbox
// (inbox.mjs), a Claude Code session picks it up and makes the change in the
// film's code, and the page reloads with it. Drafts and the cut being tried
// are kept in localStorage, per film.

const FILM_ID = __FILM_ID__;
const META = film.meta;
const CODE_ORDER = [...film.order];
const ALL = [...new Set([...CODE_ORDER, ...film.scenes])];
const CODE_BIN = ALL.filter((id) => !CODE_ORDER.includes(id));

const KEY = `sizzler:${FILM_ID}`;
const fresh = () => ({ timeline: [...CODE_ORDER], bin: [...CODE_BIN], notes: {}, durs: {}, trims: {}, outbox: [], tnotes: {}, wide: false });

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved && Array.isArray(saved.timeline) && Array.isArray(saved.bin)) {
      const state = { ...fresh(), ...saved };
      const known = (id) => ALL.includes(id);
      // If the saved timeline is the code's order apart from scenes it has
      // never seen, the code has moved on: follow it.
      const seen = [...saved.timeline, ...saved.bin];
      if (CODE_ORDER.filter((id) => seen.includes(id)).join() === saved.timeline.join()) {
        state.timeline = [...CODE_ORDER];
        state.bin = saved.bin.filter((id) => !CODE_ORDER.includes(id));
      }
      state.timeline = state.timeline.filter(known);
      state.bin = state.bin.filter(known);
      // Scenes added to the code since the last visit start in the bin.
      ALL.forEach((id) => {
        if (!state.timeline.includes(id) && !state.bin.includes(id)) state.bin.push(id);
      });
      // A trim the code has caught up with is no longer a trim.
      state.trims = { ...state.trims };
      state.durs = { ...state.durs };
      Object.keys(state.trims).forEach((id) => {
        if (META[id]?.dur != null && META[id].dur <= state.trims[id] + 0.05) {
          delete state.trims[id];
          delete state.durs[id];
        }
      });
      return state;
    }
  } catch {
    /* no storage: start from the code's cut */
  }
  return fresh();
}

// The newest state, for the playhead loop.
const live = { state: load() };

const nameOf = (id) => META[id]?.name ?? id;
const durOf = (id, state = live.state) => state.durs[id] ?? META[id]?.dur ?? 4;
// A clip's end can be dragged in: it then plays for less than the scene runs in the code.
const lenOf = (id, state = live.state) => Math.min(state.trims?.[id] ?? Infinity, durOf(id, state));
const isTrimmed = (id, state = live.state) => lenOf(id, state) < durOf(id, state) - 0.05;
const SHORTEST = 0.3;
const stamp = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;

/** Point the film at an order and a starting scene. Call before (re)mounting the visual. */
function setFilm(order, from) {
  film.order.splice(0, film.order.length, ...order);
  film.startAt(from);
}

const INBOX = "/__inbox";

const STATUS = {
  unsent: "Waiting to send",
  sent: "Sent",
  working: "Claude is working on it",
  ready: "Ready to review",
  approved: "Approved",
  rejected: "Sent back",
  cancelled: "Cancelled",
  done: "Done",
};
const CLOSED = ["done", "approved", "rejected", "cancelled"];
const CANCELLABLE = ["unsent", "sent", "working"];
/** A request that was sent back or called off can be sent again; so can one nobody has finished after this long. */
const STALE = 2 * 60 * 1000;
const unmet = (item) =>
  ["rejected", "cancelled"].includes(item.status) || (["sent", "working"].includes(item.status) && Date.now() - Date.parse(item.at) > STALE);

const PENDING = Symbol("pending");

function Editor() {
  const [state, setState] = useState(live.state);
  live.state = state;
  const [selected, setSelected] = useState(state.timeline[0] ?? null);
  const [playing, setPlaying] = useState(state.timeline[0] ?? null);
  const [player, setPlayer] = useState(0);
  const [loop, setLoop] = useState(false);
  const [drag, setDrag] = useState(null);
  const [dropAt, setDropAt] = useState(null);
  const [said, setSaid] = useState("");
  const [queue, setQueue] = useState({ up: false, listening: false, items: [] });
  const [retried, setRetried] = useState([]);
  // Scenes whose last change was sent back: the next note on them is a redo.
  const [redo, setRedo] = useState({});
  // Every clip selected, when there is more than one. `selected` is the one clicked first.
  const [multi, setMulti] = useState([]);
  const pick = (id) => {
    setCutSel(null);
    setMulti([]);
    setSelected(id);
  };
  const everything = [...state.timeline, ...state.bin];
  const inOrder = (ids) => everything.filter((id) => ids.includes(id));
  const group = inOrder(multi).length > 1 ? inOrder(multi) : selected ? [selected] : [];
  const many = group.length > 1;
  // Several scenes share one note, and one request: "seats+unseal".
  const groupKey = group.join("+");
  // The transition being looked at, named by the clip it leaves.
  const [cutSel, setCutSel] = useState(null);
  const [paused, setPaused] = useState(false);
  // The clip whose end is being dragged, and the seconds taken off since the drag began.
  const [trimming, setTrimming] = useState(null);

  const monitorRef = useRef(null);
  const trackRef = useRef(null);
  const headRef = useRef(null);
  const zoomRef = useRef(1);
  const timeRef = useRef(null);
  const noteRef = useRef(null);
  const run = useRef({ id: state.timeline[0] ?? null, el: PENDING, start: performance.now(), solo: false, clean: true, order: state.timeline });

  const update = (change) =>
    setState((now) => {
      const next = typeof change === "function" ? change(now) : { ...now, ...change };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* fine */
      }
      live.state = next;
      return next;
    });

  // Cmd+Z takes back the last change to the cut (a move, a cut to the bin, a trim); Shift+Cmd+Z puts it back.
  const past = useRef([]);
  const future = useRef([]);
  const cutOf = (s) => ({ timeline: s.timeline, bin: s.bin, trims: s.trims ?? {} });
  const remember = (cut = cutOf(live.state)) => {
    past.current.push(cut);
    future.current = [];
  };
  const undoRef = useRef(null);
  const deleteRef = useRef(null);
  undoRef.current = (again) => {
    const [from, to] = again ? [future, past] : [past, future];
    const cut = from.current.pop();
    if (!cut) return setSaid(again ? "Nothing to redo." : "Nothing to undo.");
    to.current.push(cutOf(live.state));
    update((s) => ({ ...s, ...cut }));
    setSaid(again ? "Redone." : "Undone.");
    const at = run.current.id;
    play(cut.timeline.includes(at) ? at : cut.timeline[0], { timeline: cut.timeline, solo: false });
  };

  /** Start the film at a clip. Solo loops that clip on its own, or the clips in `among`. */
  const play = (from, { solo = loop, timeline = live.state.timeline, among = null } = {}) => {
    if (!from) return;
    if (clock.paused) {
      clock.resume();
      setPaused(false);
    }
    const single = solo || !timeline.includes(from);
    const order = single ? (among?.includes(from) ? among : [from]) : timeline;
    setFilm(order, from);
    run.current = { id: from, el: PENDING, start: performance.now(), solo: single, clean: true, order };
    setPlaying(from);
    setPlayer((n) => n + 1);
  };

  // Pinch (or Cmd/Ctrl + scroll) stretches the timeline around the pointer; it then scrolls sideways.
  useEffect(() => {
    const track = trackRef.current;
    const pane = track?.parentElement;
    if (!pane) return;
    const zoomTo = (next, clientX) => {
      next = Math.max(1, Math.min(MAX_ZOOM, next));
      if (next === zoomRef.current) return;
      const pad = track.offsetLeft;
      const at = clientX - pane.getBoundingClientRect().left;
      const frac = (pane.scrollLeft + at - pad) / track.offsetWidth;
      zoomRef.current = next;
      track.style.width = `${next * 100}%`;
      pane.scrollLeft = frac * track.offsetWidth + pad - at;
    };
    const wheel = (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomTo(zoomRef.current * Math.exp(-e.deltaY * 0.01), e.clientX);
    };
    // Safari reports a pinch as gesture events instead of a wheel.
    let from = 1;
    const gestureStart = (e) => {
      e.preventDefault();
      from = zoomRef.current;
    };
    const gestureChange = (e) => {
      e.preventDefault();
      zoomTo(from * e.scale, e.clientX);
    };
    pane.addEventListener("wheel", wheel, { passive: false });
    pane.addEventListener("gesturestart", gestureStart);
    pane.addEventListener("gesturechange", gestureChange);
    return () => {
      pane.removeEventListener("wheel", wheel);
      pane.removeEventListener("gesturestart", gestureStart);
      pane.removeEventListener("gesturechange", gestureChange);
    };
  }, []);

  // Follow the visual: which scene is on screen, and where the playhead is.
  useEffect(() => {
    let frame = 0;
    const dirty = () => {
      run.current.clean = false;
    };
    document.addEventListener("visibilitychange", dirty);

    const tick = (now) => {
      frame = requestAnimationFrame(tick);
      const root = monitorRef.current;
      const r = run.current;
      if (!root || !r.id) return;

      const { id, el } = film.onScreen(root);

      if (r.el === PENDING) {
        if (id === r.id) r.el = el;
      } else if (el !== r.el) {
        const ran = (now - r.start) / 1000;
        const ended = r.id;
        const known = META[ended]?.dur ?? ran;
        // Lengths are measured as the film plays, so they follow the code. A
        // reading far from the known length is a stalled tab, not a new edit.
        if (r.clean && ran > known * 0.5 && ran < known * 2 && Math.abs(ran - durOf(ended)) > 0.08) {
          const measured = Math.round(ran * 20) / 20;
          update((s) => ({ ...s, durs: { ...s.durs, [ended]: measured } }));
        }
        run.current = { ...r, id, el, start: now, clean: !document.hidden };
        setPlaying(id);
      }

      // A trimmed clip stops where its end was dragged to: go straight to the next one.
      const at0 = run.current;
      if (at0.el !== PENDING && isTrimmed(at0.id) && (now - at0.start) / 1000 >= lenOf(at0.id)) {
        const order = at0.order?.includes(at0.id) ? at0.order : [at0.id];
        const next = order[(order.indexOf(at0.id) + 1) % order.length];
        setFilm(order, next);
        run.current = { ...at0, id: next, el: PENDING, start: now, clean: true, order };
        setPlaying(next);
        setPlayer((n) => n + 1);
        return;
      }

      const { timeline } = live.state;
      const cur = run.current;
      const total = timeline.reduce((sum, clip) => sum + lenOf(clip), 0);
      const at = timeline.indexOf(cur.id);
      const head = headRef.current;
      if (head) head.hidden = at < 0;
      if (at < 0 || total === 0) return;
      const length = lenOf(cur.id);
      const elapsed = (now - cur.start) / 1000;
      const into = cur.solo ? elapsed % length : Math.min(elapsed, length);
      const position = timeline.slice(0, at).reduce((sum, clip) => sum + lenOf(clip), 0) + into;
      // Clips are sized by length, so the playhead is placed inside its clip.
      const clipEl = trackRef.current?.querySelector(`[data-clip="${cur.id}"]`);
      if (head && clipEl) head.style.left = `${clipEl.offsetLeft + (into / length) * clipEl.offsetWidth}px`;
      if (timeRef.current) timeRef.current.textContent = `${stamp(position)} / ${stamp(total)}`;
    };

    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", dirty);
    };
  }, []);

  // Space holds the film on the frame it is showing; the right arrow then
  // steps it on a frame at a time. Not while typing a note.
  useEffect(() => {
    const typing = (el) => el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
    const down = (event) => {
      if (typing(event.target) || event.altKey) return;
      if ((event.metaKey || event.ctrlKey) && event.code === "KeyZ") {
        event.preventDefault();
        undoRef.current(event.shiftKey);
        return;
      }
      if (event.metaKey || event.ctrlKey) return;
      if (event.code === "Space") {
        event.preventDefault();
        if (!event.repeat) setPaused(clock.toggle());
      } else if (event.code === "Backspace" || event.code === "Delete") {
        event.preventDefault();
        if (!event.repeat) deleteRef.current();
      } else if (event.code === "ArrowRight" && clock.paused) {
        event.preventDefault();
        clock.step();
      }
    };
    // A focused button would otherwise be pressed by the same key.
    const up = (event) => {
      if (event.code === "Space" && !typing(event.target)) event.preventDefault();
    };
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
    };
  }, []);

  // The inbox: send what is waiting, then read back the queue.
  useEffect(() => {
    let stopped = false;
    let busy = false;
    let seen = "";
    const beat = async () => {
      if (busy) return;
      busy = true;
      try {
        const waiting = live.state.outbox ?? [];
        if (waiting.length) {
          const sent = await fetch(`${INBOX}/send`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(waiting[0]),
          });
          if (sent.ok) update((s) => ({ ...s, outbox: (s.outbox ?? []).slice(1) }));
        }
        const text = await (await fetch(`${INBOX}/requests`)).text();
        if (!stopped && text !== seen) {
          seen = text;
          setQueue({ up: true, ...JSON.parse(text) });
        }
      } catch {
        seen = "";
        if (!stopped) setQueue((now) => (now.up || now.listening ? { ...now, up: false, listening: false } : now));
      }
      busy = false;
    };
    beat();
    const timer = window.setInterval(beat, 1200);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, []);

  /** Hand a request to Claude, with the cut as it stands. */
  const send = (kind, text, scene = null) => {
    const { timeline, bin } = live.state;
    update((s) => ({ ...s, outbox: [...(s.outbox ?? []), { kind, scene, text, timeline, bin, codeOrder: CODE_ORDER }] }));
    setSaid("Sent to Claude.");
  };

  /** Enter sends; Shift+Enter is a new line. */
  const onEnter = (action) => (event) => {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    action(event.target.value.trim());
  };

  useEffect(() => {
    if (!said) return undefined;
    const timer = clock.real.setTimeout(() => setSaid(""), 4000);
    return () => clock.real.clearTimeout(timer);
  }, [said]);

  const total = state.timeline.reduce((sum, id) => sum + lenOf(id, state), 0);
  const inFilm = selected && state.timeline.includes(selected);

  /** Put clips at an index of the timeline, together, from wherever they are. */
  const place = (ids, index) => {
    const before = state.timeline.slice(0, index).filter((clip) => ids.includes(clip)).length;
    const timeline = state.timeline.filter((clip) => !ids.includes(clip));
    const at = Math.max(0, Math.min(timeline.length, index - before));
    timeline.splice(at, 0, ...ids);
    if (timeline.join() !== state.timeline.join()) remember();
    update({ timeline, bin: state.bin.filter((clip) => !ids.includes(clip)) });
    if (ids.length === 1) pick(ids[0]);
    play(ids[0], { timeline, solo: false });
  };

  const shelve = (ids) => {
    const out = ids.filter((id) => state.timeline.includes(id));
    if (!out.length) return;
    const timeline = state.timeline.filter((clip) => !out.includes(clip));
    remember();
    update({ timeline, bin: [...state.bin, ...out] });
    if (ids.length === 1) pick(ids[0]);
    play(timeline[0], { timeline, solo: false });
  };
  // Delete takes the selected clips out of the film; they wait in the bin.
  deleteRef.current = () => shelve(group);

  /** A click selects one clip. Cmd-click adds or removes one; Shift-click takes the run from the first. */
  const select = (id, event) => {
    const add = event?.metaKey || event?.ctrlKey;
    if (!selected || !(add || event?.shiftKey)) {
      pick(id);
      play(id);
      return;
    }
    let next;
    if (add) {
      next = group.includes(id) ? group.filter((each) => each !== id) : [...group, id];
    } else {
      const list = [state.timeline, state.bin].find((each) => each.includes(id) && each.includes(selected));
      const [a, b] = list ? [list.indexOf(selected), list.indexOf(id)].sort((x, y) => x - y) : [];
      next = list ? list.slice(a, b + 1) : [...new Set([...group, id])];
    }
    next = inOrder(next);
    if (!next.length) return;
    setCutSel(null);
    setMulti(next.length > 1 ? next : []);
    if (!next.includes(selected)) setSelected(next[0]);
    if (loop) play(next[0], { solo: true, among: next });
  };

  // Dragging one of several selected clips takes them all.
  const dragging = drag ? (many && group.includes(drag) ? group : [drag]) : [];

  const overTrack = (event) => {
    if (!drag) return;
    event.preventDefault();
    const clips = [...trackRef.current.querySelectorAll(".ed-clip")];
    let index = clips.findIndex((clip) => {
      const box = clip.getBoundingClientRect();
      return event.clientX < box.left + box.width / 2;
    });
    if (index < 0) index = clips.length;
    setDropAt(index);
  };

  const endDrag = () => {
    setDrag(null);
    setDropAt(null);
  };

  // A transition is named by the two clips either side of it: "seats>unseal".
  const nextOf = (id) => state.timeline[(state.timeline.indexOf(id) + 1) % state.timeline.length];
  const cutKey = (id) => `${id}>${nextOf(id)}`;
  const sceneLabel = (scene) =>
    scene.includes(">")
      ? scene
          .split(">")
          .map((id) => nameOf(id))
          .join(" \u2192 ")
      : scene
          .split("+")
          .map((id) => nameOf(id))
          .join(", ");
  const reordered = state.timeline.join() !== CODE_ORDER.join();
  const trimmed = state.timeline.filter((id) => isTrimmed(id, state));
  const sendCut = () => {
    const ask = [];
    if (reordered) ask.push(`Make this the running order: ${state.timeline.join(" > ")}. It is currently: ${CODE_ORDER.join(" > ")}.`);
    if (trimmed.length)
      ask.push(
        `Shorten ${trimmed.length > 1 ? "these scenes" : "this scene"} by taking time off the end: ${trimmed
          .map((id) => `${id} to ${lenOf(id, state).toFixed(2)}s (it runs ${durOf(id, state).toFixed(2)}s)`)
          .join("; ")}.`,
      );
    send(reordered ? "order" : "trim", ask.join(" "), reordered ? null : trimmed.join("+"));
  };

  /** Drag a clip's right edge to shorten it. The rest of the timeline holds still until it is let go. */
  const startTrim = (id) => (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const full = durOf(id);
    const from = lenOf(id);
    const perSecond = handle.parentElement.offsetWidth / from;
    const x0 = event.clientX;
    const before = cutOf(live.state);
    let to = from;
    // Zoomed in far enough, the end moves in hundredths of a second rather than twentieths.
    const steps = perSecond >= FINE_FROM ? 100 : 20;
    try {
      handle.setPointerCapture(event.pointerId);
    } catch {
      /* no pointer to hold: the moves still arrive while it stays over the handle */
    }
    const move = (e) => {
      const want = from + (e.clientX - x0) / perSecond;
      to = Math.max(Math.min(SHORTEST, full), Math.min(full, Math.round(want * steps) / steps));
      setTrimming({ id, gap: Math.max(0, from - to) });
      update((s) => ({ ...s, trims: { ...s.trims, [id]: to } }));
    };
    const done = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", done);
      handle.removeEventListener("pointercancel", done);
      setTrimming(null);
      if (to >= full - 0.05) untrim(id);
      if (to !== from) {
        remember(before);
        pick(id);
        play(id);
      }
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", done);
    handle.addEventListener("pointercancel", done);
  };
  const untrim = (id) =>
    update((s) => {
      const trims = { ...s.trims };
      delete trims[id];
      return { ...s, trims };
    });

  const copyForChat = (text) => {
    const failed = () => setSaid("Could not copy. Check the browser's clipboard permission for this page.");
    if (!navigator.clipboard) return failed();
    navigator.clipboard.writeText(text).then(() => setSaid("Copied with scene details. Paste it into the chat."), failed);
  };

  /** The inspector for a transition: the cut after a clip. */
  const transitionPanel = (id) => {
    const to = nextOf(id);
    const key = cutKey(id);
    const at = state.timeline.slice(0, state.timeline.indexOf(id) + 1).reduce((sum, clip) => sum + lenOf(clip, state), 0);
    const wraps = state.timeline.indexOf(id) === state.timeline.length - 1;
    const how = film.transition?.(id, to) ?? "a cut";
    const draft = state.tnotes?.[key] || "";
    const setDraft = (text) => update((s) => ({ ...s, tnotes: { ...(s.tnotes ?? {}), [key]: text } }));
    const ready = readyFor(key);
    const card = [
      `[${film.name} film \u00b7 transition \u00b7 ${nameOf(id)} \u2192 ${nameOf(to)} \u00b7 at ${stamp(at)}${wraps ? ", where the film loops" : ""}]`,
      `How it cuts now: ${nameOf(to)} arrives with ${how}`,
      `Out of: ${META[id]?.what || "unknown"} (${film.code?.scene?.(id) ?? id})`,
      `Into: ${META[to]?.what || "unknown"} (${film.code?.scene?.(to) ?? to})`,
      `Code: ${film.code?.transitions ?? "the film's source"}`,
      "",
      `My note: ${draft.trim() || "(write here)"}`,
    ].join("\n");
    return (
      <>
        <div className="ed-inspector__head">
          <h2>
            {nameOf(id)} {"\u2192"} {nameOf(to)}
          </h2>
          <span>Transition at {stamp(at)}</span>
        </div>
        {ready ? (
          <div className="ed-review">
            <strong>Ready for you</strong>
            <p className="ed-review__ask">You asked: {ready.text}</p>
            {ready.reply ? <p>{ready.reply}</p> : null}
            {reviewButtons(ready)}
          </div>
        ) : null}
        <p className="ed-what">
          {nameOf(to)} arrives with {how}.{wraps ? " This is where the film loops." : ""}
        </p>
        <label htmlFor="ed-tnote">Note on this transition</label>
        <textarea
          id="ed-tnote"
          ref={noteRef}
          rows={4}
          value={draft}
          placeholder="Type a note and press Enter. Claude makes the change."
          onKeyDown={onEnter((text) => {
            if (!text) return;
            sendNote(text, key, "transition");
            setDraft("");
          })}
          onChange={(event) => setDraft(event.target.value)}
        />
        <p className="ed-keys">
          <span>Enter sends it to Claude to change.</span>
          <button type="button" onClick={() => copyForChat(card)}>
            Copy for chat
          </button>
        </p>
        <div className="ed-actions">
          <button type="button" onClick={() => play(id, { solo: false })}>
            Watch it, from the start of {nameOf(id)}
          </button>
        </div>
      </>
    );
  };

  // Everything Claude has been asked, newest first, with what is still waiting to go.
  const asked = [...(state.outbox ?? []).map((item, i) => ({ ...item, id: `unsent-${i}`, status: "unsent" })).reverse(), ...[...queue.items].reverse()];
  // The list in the inspector is only about what is selected: this scene or
  // this transition. A new running order belongs to no scene, so it shows
  // everywhere until it is settled.
  const focus = cutSel && state.timeline.includes(cutSel) ? cutKey(cutSel) : many ? groupKey : selected;
  // A request made on several scenes is about each of them, and about the same set selected again.
  const about = (item, id) => {
    if (!item.scene || !id) return false;
    if (item.scene === id) return true;
    if (item.scene.includes(">") || id.includes(">")) return false;
    const [its, ours] = [item.scene.split("+"), id.split("+")];
    return ours.length > 1 ? its.length === ours.length && ours.every((each) => its.includes(each)) : its.includes(id);
  };
  const shown = asked.filter((item) => (item.scene ? about(item, focus) : !CLOSED.includes(item.status)));
  const openFor = (id) => asked.find((item) => about(item, id) && !CLOSED.includes(item.status));
  const readyFor = (id) => asked.find((item) => about(item, id) && item.status === "ready");

  /** Play what a finished request changed: its scene on a loop, or the whole film. */
  const watch = (item) => {
    if (item.scene?.includes(">")) {
      const [from] = item.scene.split(">");
      setLoop(false);
      if (state.timeline.includes(from)) {
        setCutSel(from);
        play(from, { solo: false });
      }
      return;
    }
    const scenes = inOrder(item.scene?.split("+") ?? []);
    if (scenes.length > 1) {
      setCutSel(null);
      setMulti(scenes);
      setSelected(scenes[0]);
      setLoop(true);
      play(scenes[0], { solo: true, among: scenes });
    } else if (item.scene && everything.includes(item.scene)) {
      pick(item.scene);
      setLoop(true);
      play(item.scene, { solo: true });
    } else {
      setLoop(false);
      play(state.timeline[0], { solo: false });
    }
  };

  const review = (item, status) => {
    setQueue((now) => ({ ...now, items: now.items.map((each) => (each.id === item.id ? { ...each, status } : each)) }));
    fetch(`${INBOX}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: item.id, status }),
    }).catch(() => setSaid("Could not reach the inbox. Try again in a moment."));
    if (status === "rejected") {
      setRedo((now) => ({ ...now, [item.scene ?? "film"]: item.id }));
      setSaid(
        item.scene
          ? "Sent back and undone. Type what you wanted instead and press Enter."
          : "Sent back and undone. Tell Claude in the chat what you wanted instead.",
      );
      clock.real.setTimeout(() => noteRef.current?.focus(), 0);
    } else {
      setSaid(status === "cancelled" ? "Cancelled. Claude will stop and undo anything half done." : "Approved.");
    }
  };

  /** Call off a request Claude has not finished. One that never left is just dropped. */
  const cancel = (item) => {
    if (item.status !== "unsent") return review(item, "cancelled");
    const index = Number(String(item.id).replace("unsent-", ""));
    update((s) => ({ ...s, outbox: (s.outbox ?? []).filter((_, i) => i !== index) }));
  };

  /** Send a request that was not carried out again, as it was. One still open is called off first. */
  const retry = (item) => {
    if (["sent", "working"].includes(item.status)) review(item, "cancelled");
    setRetried((now) => [...now, item.id]);
    send(item.kind || (item.scene ? "note" : "film"), item.text, item.scene ?? null);
  };

  const reviewButtons = (item) => (
    <span className="ed-review__buttons">
      <button type="button" onClick={() => watch(item)}>
        Watch
      </button>
      <button type="button" className="ed-primary" onClick={() => review(item, "approved")}>
        Approve
      </button>
      <button type="button" onClick={() => review(item, "rejected")}>
        Not right
      </button>
    </span>
  );

  /** A note, or a redo if the last change to this scene was sent back. */
  const sendNote = (text, scene = null, kind = scene ? "note" : "film") => {
    const key = scene ?? "film";
    if (redo[key]) {
      send("redo", `Still not right after #${redo[key]}: ${text}`, scene);
      setRedo((now) => ({ ...now, [key]: undefined }));
    } else {
      send(kind, text, scene);
    }
  };

  const thumb = (id) => ({ backgroundImage: `url(/films/${FILM_ID}/thumbs/${id}.png)` });

  return (
    <div className="ed">
      <header className="ed-top">
        <h1>
          Sizzler <span>{film.name}</span>
        </h1>
        <span className="ed-top__meta">
          {state.timeline.length} clips, {stamp(total)}
        </span>
        <span className="ed-top__said" role="status">
          {said}
        </span>
        <span className={`ed-link${queue.listening ? " is-on" : ""}`}>
          {queue.listening ? "Claude is listening" : "Claude is not listening. Notes will send when it is."}
        </span>
        <button type="button" className="ed-primary" onClick={sendCut} disabled={!reordered && !trimmed.length}>
          Apply this cut
        </button>
      </header>

      <aside
        className={`ed-bin${dragging.some((id) => state.timeline.includes(id)) ? " is-target" : ""}`}
        onDragOver={(event) => drag && event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          if (drag) shelve(dragging);
          endDrag();
        }}
      >
        <h2>Not in the film</h2>
        <p className="ed-hint">Drag a clip onto the timeline to add it. Drag one here to cut it.</p>
        <div className="ed-bin__list">
          {state.bin.map((id) => (
            <button
              key={id}
              type="button"
              className={`ed-binclip${group.includes(id) ? " is-selected" : ""}`}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData("text/plain", id);
                event.dataTransfer.effectAllowed = "move";
                setDrag(id);
              }}
              onDragEnd={endDrag}
              onClick={(event) => select(id, event)}
            >
              <span className="ed-binclip__thumb" style={thumb(id)} />
              <span className="ed-binclip__name">{nameOf(id)}</span>
              <span className="ed-binclip__dur">{durOf(id, state).toFixed(1)}s</span>
            </button>
          ))}
          {state.bin.length === 0 ? <p className="ed-hint">Every scene is in the film.</p> : null}
        </div>
      </aside>

      <main className="ed-stage">
        <div className={`ed-monitor${state.wide ? " is-wide" : ""}`} ref={monitorRef}>
          {run.current.id ? (
            <div className="ed-player">
              <film.Player key={player} />
            </div>
          ) : (
            <p className="ed-hint">The timeline is empty.</p>
          )}
        </div>
        <div className="ed-transport">
          <button type="button" className={paused ? "is-on" : ""} aria-pressed={paused} onClick={() => setPaused(clock.toggle())}>
            {paused ? "Play" : "Pause"} <kbd>Space</kbd>
          </button>
          <button type="button" disabled={!paused} onClick={() => clock.step()}>
            Next frame <kbd>{"\u2192"}</kbd>
          </button>
          <button type="button" onClick={() => play(state.timeline[0], { solo: false })} disabled={!state.timeline.length}>
            Play from start
          </button>
          <button
            type="button"
            className={loop ? "is-on" : ""}
            aria-pressed={loop}
            onClick={() => {
              const next = !loop;
              setLoop(next);
              if (selected) play(group[0], { solo: next, among: group });
            }}
          >
            Loop selected {many ? "clips" : "clip"}
          </button>
          <button type="button" onClick={() => update({ wide: !state.wide })}>
            {state.wide ? "Portrait" : "Landscape"}
          </button>
          <span className="ed-time" ref={timeRef}>
            0:00.0 / {stamp(total)}
          </span>
        </div>
      </main>

      <aside className="ed-inspector">
        {cutSel && state.timeline.includes(cutSel) ? (
          transitionPanel(cutSel)
        ) : many ? (
          <>
            <div className="ed-inspector__head">
              <h2>{group.length} scenes</h2>
              <span>{group.reduce((sum, id) => sum + durOf(id, state), 0).toFixed(1)}s together</span>
            </div>
            {readyFor(groupKey) ? (
              <div className="ed-review">
                <strong>Ready for you</strong>
                <p className="ed-review__ask">You asked: {readyFor(groupKey).text}</p>
                {readyFor(groupKey).reply ? <p>{readyFor(groupKey).reply}</p> : null}
                {reviewButtons(readyFor(groupKey))}
              </div>
            ) : null}
            <p className="ed-what">{sceneLabel(groupKey)}</p>
            <label htmlFor="ed-note">Note on these scenes</label>
            <textarea
              id="ed-note"
              ref={noteRef}
              rows={4}
              value={state.notes[groupKey] || ""}
              placeholder="Type a note and press Enter. Claude makes the change."
              onKeyDown={onEnter((text) => {
                if (!text) return;
                sendNote(text, groupKey);
                update((s) => ({ ...s, notes: { ...s.notes, [groupKey]: "" } }));
              })}
              onChange={(event) => update((s) => ({ ...s, notes: { ...s.notes, [groupKey]: event.target.value } }))}
            />
            <div className="ed-actions">
              {group.every((id) => state.timeline.includes(id)) ? null : (
                <button
                  type="button"
                  onClick={() =>
                    place(
                      group.filter((id) => !state.timeline.includes(id)),
                      state.timeline.length,
                    )
                  }
                >
                  Add to the end of the film
                </button>
              )}
            </div>
          </>
        ) : selected ? (
          <>
            <div className="ed-inspector__head">
              <h2>{nameOf(selected)}</h2>
              <span>{inFilm ? `Clip ${state.timeline.indexOf(selected) + 1} of ${state.timeline.length}` : "Not in the film"}</span>
            </div>

            <>
              {readyFor(selected) ? (
                <div className="ed-review">
                  <strong>Ready for you</strong>
                  <p className="ed-review__ask">You asked: {readyFor(selected).text}</p>
                  {readyFor(selected).reply ? <p>{readyFor(selected).reply}</p> : null}
                  {reviewButtons(readyFor(selected))}
                </div>
              ) : null}
              <p className="ed-what">{META[selected]?.what ?? "A scene in the code that the editor has no description for."}</p>
              <p className="ed-copy">
                <span>On screen</span>
                {META[selected]?.copy ?? "Unknown"}
              </p>
              <p className="ed-copy">
                <span>Length</span>
                {lenOf(selected, state).toFixed(2)}s{isTrimmed(selected, state) ? `, trimmed from ${durOf(selected, state).toFixed(2)}s` : ""}
              </p>
              <label htmlFor="ed-note">Note</label>
              <textarea
                id="ed-note"
                ref={noteRef}
                rows={4}
                value={state.notes[selected] || ""}
                placeholder="Type a note and press Enter. Claude makes the change."
                onKeyDown={onEnter((text) => {
                  if (!text) return;
                  sendNote(text, selected);
                  update((s) => ({ ...s, notes: { ...s.notes, [selected]: "" } }));
                })}
                onChange={(event) => update((s) => ({ ...s, notes: { ...s.notes, [selected]: event.target.value } }))}
              />
            </>

            <div className="ed-actions">
              {inFilm ? null : (
                <button type="button" onClick={() => place([selected], state.timeline.length)}>
                  Add to the end of the film
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="ed-hint">Select a clip to see it here.</p>
        )}

        <div className="ed-inspector__foot">
          <h3>Sent to: {queue.model || "unknown model"}</h3>
          {shown.length === 0 ? (
            <p className="ed-hint">Nothing sent for {focus?.includes(">") ? "this transition" : many ? "these scenes" : "this scene"} yet.</p>
          ) : null}
          <ol className="ed-queue">
            {shown.slice(0, 8).map((item) => (
              <li key={item.id} data-status={item.status}>
                <span className="ed-queue__status">
                  {STATUS[item.status] ?? item.status}
                  {item.status === "rejected" ? (item.undone ? ", change undone" : item.undone === false ? ", Claude is undoing it" : "") : ""}
                  {item.scene ? ` \u00b7 ${sceneLabel(item.scene)}` : ""}
                </span>
                <span className="ed-queue__text">{item.text}</span>
                {item.reply ? <span className="ed-queue__reply">{item.reply}</span> : null}
                {item.status === "ready" ? reviewButtons(item) : null}
                {unmet(item) && !retried.includes(item.id) ? (
                  <span className="ed-review__buttons">
                    <button type="button" onClick={() => retry(item)}>
                      Retry
                    </button>
                  </span>
                ) : null}
                {CANCELLABLE.includes(item.status) ? (
                  <button type="button" className="ed-queue__cancel" aria-label="Cancel this request" title="Cancel" onClick={() => cancel(item)}>
                    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                      <path d="M2 2l8 8M10 2l-8 8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                    </svg>
                  </button>
                ) : null}
              </li>
            ))}
          </ol>
        </div>
      </aside>

      <section className="ed-timeline" aria-label="Timeline">
        <div
          className="ed-track"
          ref={trackRef}
          onDragOver={overTrack}
          onDragLeave={() => setDropAt(null)}
          onDrop={(event) => {
            event.preventDefault();
            if (drag && dropAt != null) place(dragging, dropAt);
            endDrag();
          }}
        >
          {state.timeline.flatMap((id, i) => [
            <div
              key={id}
              data-clip={id}
              className={[
                "ed-clip",
                group.includes(id) ? "is-selected" : "",
                playing === id ? "is-playing" : "",
                dragging.includes(id) ? "is-dragging" : "",
                isTrimmed(id, state) ? "is-trimmed" : "",
                trimming?.id === id ? "is-trimming" : "",
                dropAt === i ? "drop-before" : "",
                dropAt === state.timeline.length && i === state.timeline.length - 1 ? "drop-after" : "",
              ].join(" ")}
              style={{ flexGrow: lenOf(id, state) }}
            >
              <button
                type="button"
                className="ed-clip__film"
                style={thumb(id)}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData("text/plain", id);
                  event.dataTransfer.effectAllowed = "move";
                  setDrag(id);
                }}
                onDragEnd={endDrag}
                onClick={(event) => select(id, event)}
              >
                <span className="ed-clip__label">
                  <b>{nameOf(id)}</b> {lenOf(id, state).toFixed(trimming?.id === id ? 2 : 1)}s
                </span>
              </button>
              <span
                className="ed-trim"
                title="Drag to shorten. Double-click for the full length."
                onPointerDown={startTrim(id)}
                onDoubleClick={() => {
                  if (state.trims?.[id] == null) return;
                  remember();
                  untrim(id);
                }}
              />
              <button
                type="button"
                className={`ed-cut${cutSel === id ? " is-selected" : ""}`}
                aria-label={`Transition from ${nameOf(id)} to ${nameOf(nextOf(id), state)}`}
                onClick={() => {
                  setCutSel(id);
                  play(id, { solo: false });
                }}
              >
                <i />
              </button>
              {/* Under the clip: what is open on it or its transition. */}
              <div className="ed-clip__foot">
                <div className="ed-clip__open">
                  {readyFor(id) || openFor(id) || (state.notes[id] || "").trim() ? (
                    <button
                      type="button"
                      className={`ed-clip__note${readyFor(id) ? " is-ready" : openFor(id) ? " is-open" : (state.notes[id] || "").trim() ? " has-text" : ""}`}
                      onClick={() => {
                        if (readyFor(id)) return watch(readyFor(id));
                        pick(id);
                        clock.real.setTimeout(() => noteRef.current?.focus(), 0);
                      }}
                    >
                      {readyFor(id)
                        ? "Ready!"
                        : openFor(id)
                          ? `${STATUS[openFor(id).status] ?? openFor(id).status}: ${openFor(id).text}`
                          : (state.notes[id] || "").trim()}
                    </button>
                  ) : null}
                  {readyFor(cutKey(id)) || openFor(cutKey(id)) || (state.tnotes?.[cutKey(id)] || "").trim() ? (
                    <button
                      type="button"
                      className={`ed-clip__note ed-clip__tnote${readyFor(cutKey(id)) ? " is-ready" : openFor(cutKey(id)) ? " is-open" : (state.tnotes?.[cutKey(id)] || "").trim() ? " has-text" : ""}`}
                      onClick={() => {
                        if (readyFor(cutKey(id))) return watch(readyFor(cutKey(id)));
                        setCutSel(id);
                        clock.real.setTimeout(() => noteRef.current?.focus(), 0);
                      }}
                    >
                      {readyFor(cutKey(id))
                        ? "Ready!"
                        : openFor(cutKey(id))
                          ? `${STATUS[openFor(cutKey(id)).status] ?? openFor(cutKey(id)).status}: ${openFor(cutKey(id)).text}`
                          : (state.tnotes?.[cutKey(id)] || "").trim()}{" "}
                      {"\u2192"}
                    </button>
                  ) : null}
                </div>
              </div>
            </div>,
            // While an end is dragged in, what it gives up stays open so nothing else moves.
            trimming?.id === id && trimming.gap > 0 ? <i key={`${id}-gap`} className="ed-trimgap" style={{ flexGrow: trimming.gap }} /> : null,
          ])}
          {state.timeline.length === 0 ? <p className="ed-hint">Drag a clip here to start the film.</p> : null}
          <span className="ed-playhead" ref={headRef} hidden />
        </div>
        <span className="ed-mark">{"\u00a9"}</span>
      </section>
    </div>
  );
}

/** How far the timeline stretches, and the pixels per second from which trimming goes fine. */
const MAX_ZOOM = 40;
const FINE_FROM = 300;

/** ?thumb=scene plays that scene alone, cropped for a clip thumbnail; &whole=1 shows the whole stage at half size. */
function Thumb() {
  const box = params.has("whole") ? { left: 0, top: 0, width: film.stage.width / 2, height: film.stage.height / 2 } : film.thumb;
  return (
    <div className="ed-thumb ed-player" style={box}>
      <film.Player />
    </div>
  );
}

const params = new URLSearchParams(window.location.search);
const thumbScene = params.get("thumb");
if (thumbScene) setFilm([thumbScene], thumbScene);
else if (live.state.timeline.length) setFilm(live.state.timeline, live.state.timeline[0]);

document.title = `Sizzler \u00b7 ${film.name}`;
document.documentElement.style.setProperty("--stage-w", film.stage.width);
document.documentElement.style.setProperty("--stage-h", film.stage.height);
document.documentElement.style.setProperty("--ground", film.ground ?? "#fff");

const root = (window.__sizzlerRoot ??= createRoot(document.getElementById("root")));
root.render(thumbScene ? <Thumb /> : <Editor />);

// The film is being edited in its own project while this is open: always show the latest.
if (import.meta.hot) import.meta.hot.on("vite:beforeUpdate", () => window.location.reload());
