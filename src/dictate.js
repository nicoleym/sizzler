// Hold Space in a text field to dictate into it; let go to stop.
//
// A tap of Space still types a space straight away. Once the key has been held
// for HOLD ms, that space is taken back and the browser's speech recognition
// writes into the field at the caret, live, until the key comes up. Pressing
// any other key first means the user is just typing, and nothing happens.
//
// The words are put in with an `input` event, so React fields see them as
// typing. The field carries `data-dictating` while it is listening.

const HOLD = 400;

const Recognition = () => window.SpeechRecognition || window.webkitSpeechRecognition;
const field = (el) =>
  el && !el.readOnly && !el.disabled && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && /^(text|search|)$/.test(el.type))) ? el : null;

let timer = 0;
let held = null; // the field Space went down in
let session = null; // { el, rec, start, text }

function write(el, text, from, to) {
  el.setRangeText(text, from, to, "end");
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function begin(el) {
  // Take back the space the key press typed.
  const caret = el.selectionStart;
  if (caret > 0 && el.selectionEnd === caret && el.value[caret - 1] === " ") write(el, "", caret - 1, caret);

  const rec = new (Recognition())();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = navigator.language || "en-US";
  const mine = { el, rec, start: el.selectionStart, text: "" };
  session = mine;

  rec.onresult = (event) => {
    let said = "";
    for (const result of event.results) said += result[0].transcript;
    said = said.replace(/\s+/g, " ").trim();
    if (!said) return;
    // Keep a space between what was there and what was said.
    const before = el.value[mine.start - 1];
    const next = (before && !/\s/.test(before) ? " " : "") + said;
    // If the field was edited since the last words, write at the caret instead.
    const end = mine.start + mine.text.length;
    if (el.value.slice(mine.start, end) !== mine.text) {
      mine.start = el.selectionStart;
      mine.text = "";
      write(el, next, mine.start, mine.start);
    } else {
      write(el, next, mine.start, end);
    }
    mine.text = next;
  };
  rec.onend = () => {
    el.removeAttribute("data-dictating");
    if (session === mine) session = null;
  };
  rec.onerror = () => {};

  el.setAttribute("data-dictating", "");
  try {
    rec.start();
  } catch {
    rec.onend();
  }
}

function release() {
  clearTimeout(timer);
  timer = 0;
  held = null;
  // stop(), not abort(): the last words still arrive after the key is up.
  if (session) session.rec.stop();
}

window.addEventListener(
  "keydown",
  (event) => {
    if (event.code !== "Space" || event.metaKey || event.ctrlKey || event.altKey) {
      // Another key while Space is down: fast typing, not a hold.
      if (!session) release();
      return;
    }
    const el = field(event.target);
    if (!el || !Recognition()) return;
    if (event.repeat || session) {
      // A held Space does not fill the field with spaces.
      event.preventDefault();
      return;
    }
    held = el;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = 0;
      if (held === el && document.activeElement === el) begin(el);
    }, HOLD);
  },
  true,
);

window.addEventListener("keyup", (event) => event.code === "Space" && release(), true);
window.addEventListener("blur", release);
document.addEventListener("focusout", (event) => (event.target === held || event.target === session?.el) && release());
