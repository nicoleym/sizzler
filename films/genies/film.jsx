// The Genies film, for Sizzler. Every field is documented at the top of
// films/jury/film.jsx.
import { GENIES_CLIPS, GENIES_ORDER, GeniesVisual } from "/Users/nicolemuther/Desktop/nym/src/components/works/GeniesVisual.jsx";
import { EDIT_BEATS } from "/Users/nicolemuther/Desktop/nym/src/components/works/GeniesEdit.jsx";
import "/Users/nicolemuther/Desktop/nym/src/design-system/work-visuals.css";
import "./film.css";

export default {
  name: "Genies",
  stage: { width: 586, height: 946 },
  ground: "#f4f4f2", // the paper of the site's folder view
  Player: GeniesVisual,
  order: GENIES_ORDER,
  // scene-1, scene-4 and scene-6 are recordings on disk that the feed does not use.
  scenes: [...Object.keys(GENIES_CLIPS), ...Object.keys(EDIT_BEATS)],

  // In dev the player opens on the scene named in ?genies=.
  startAt(id) {
    const url = new URL(window.location.href);
    url.searchParams.set("genies", id);
    window.history.replaceState(null, "", url);
  },

  // The player leaves a marker naming its scene, new each time a scene starts.
  onScreen(root) {
    const el = root.querySelector(".genies-marker");
    return { id: el?.dataset.scene ?? GENIES_ORDER[0], el };
  },

  meta: {
    "scene-5": { name: "Look 1", dur: 3.25, what: "The Yours feed opens on the first avatar, a recording from the app played at 1.6x, under the feed's chrome.", copy: "Yours / @youngnicoley" },
    "scene-2": { name: "Look 2", dur: 3.5, what: "The feed swipes up to the second avatar, played at 1.6x.", copy: "Yours / @youngnicoley" },
    "scene-7": { name: "Look 3", dur: 3.125, what: "The feed swipes up to the third avatar, played at 1.6x.", copy: "Yours / @youngnicoley" },
    "scene-3": { name: "Look 4", dur: 1.0, what: "The feed swipes up to the fourth avatar, pink hair and a cow-print dress. Only the last second before the freeze plays (8.4s to 9.4s of the recording), ending on the last frame where she faces the camera.", copy: "Yours / @youngnicoley" },
    body: { name: "Body", dur: 4.45, what: "The editor comes up over the frozen avatar. Two pinches, upper body then legs, widen her as the fingers spread, then her head is tapped.", copy: "Tap and pinch to resize a body area / Presets, Muscle, Neck, Shoulder, Chest" },
    hair: { name: "Hair", dur: 3.1, what: "The camera pushes in on her head, the swatch row comes in, and two taps take her hair mint, then blue.", copy: "Hair, Brows, Eyes, Nose, Lips, Jaw" },
    lips: { name: "Lips", dur: 2.4, what: "The Lips tab is tapped, the camera goes closer, a swatch tap takes her lips plum, and a second puts them back to her natural colour.", copy: "Hair, Brows, Eyes, Nose, Lips, Jaw" },
    jacket: { name: "Jacket", dur: 6.3, what: "The drawer is dragged up to full screen and she moves into a small picture-in-picture window. A silver puffer is tapped and appears on her, the window is tapped and enlarges, then a navy crocodile-leather jacket and a pink fur jacket are tried in turn; she keeps the fur. One swipe down takes the drawer and the window away, the tick is tapped, and she sits finished in the feed for a moment.", copy: "Tops, Jackets, Bottoms, Dresses, Shoes / Interact with your Genie!" },
  },

  transition(from, to) {
    if (EDIT_BEATS[from] && EDIT_BEATS[to]) {
      return EDIT_BEATS[from][1] === EDIT_BEATS[to][0]
        ? "none: one unbroken edit, the beats run straight into each other"
        : "the edit jumps to this beat's point in its timeline";
    }
    if (EDIT_BEATS[to]) return from === "scene-3" ? "the clip freezes and the editor fades up over that same frame" : "a cut to the frozen fourth avatar, then the editor";
    return "a swipe up the feed";
  },

  code: {
    scene: (id) =>
      EDIT_BEATS[id]
        ? `the ${id} stretch of the timeline T (EDIT_BEATS.${id}), with lookAt, cameraAt, touchesAt and cueAt, in src/components/works/GeniesEdit.jsx; styles under "Genies, the edit" in src/design-system/work-visuals.css`
        : `GENIES_CLIPS["${id}"] in src/components/works/GeniesVisual.jsx; the recording is public/assets/works/genies/${id}.mp4`,
    transitions: "GENIES_ORDER and the feed swipe in src/components/works/GeniesVisual.jsx (.genies-feed in work-visuals.css); EDIT_BEATS in GeniesEdit.jsx",
  },

  // The stage at half size, shifted so the phone's screen fills a 195 x 428 window.
  thumb: { left: -49, top: -22.5, width: 293, height: 473 },
};
