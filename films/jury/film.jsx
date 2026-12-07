// The Jury film, for Sizzler. This is the whole contract between a film and
// the editor; a new film needs a file like this one and a film.json beside it.
//
//   name        what the editor calls the film
//   stage       the film's frame, in its own units (sets the monitor's shape)
//   ground      what the film sits on where it is really shown (the monitor's background)
//   Player      the film's real player component; Sizzler remounts it to restart
//   order       the live array of scene ids the player reads; Sizzler rewrites it in place
//   scenes      every scene that exists, in the film or not
//   startAt     make the next mount of Player begin on this scene
//   onScreen    which scene is showing right now: { id, el } (el only has to change when a scene restarts)
//   meta        per scene: name, usual length in seconds, what happens, what is on screen
//   transition  how one scene hands over to the next, in words
//   code        where to point Claude: a short hint per scene and for transitions
//   thumb       how to crop the stage for a clip thumbnail (CSS box for the player)
import { JuryVisual } from "/Users/nicolemuther/Desktop/nym/src/components/works/JuryVisual.jsx";
import { JURY_SCENES, SCENE_ENTER, SCENE_ORDER } from "/Users/nicolemuther/Desktop/nym/src/components/works/JuryScenes.jsx";
import "/Users/nicolemuther/Desktop/nym/src/design-system/work-visuals.css";
import "./film.css";

const ENTER_WORDS = { fade: "a fade", push: "a push, like a navigation", cut: "a hard cut" };

export default {
  name: "Jury",
  stage: { width: 586, height: 946 },
  ground: "#f4f4f2", // the paper of the site's folder view
  Player: JuryVisual,
  order: SCENE_ORDER,
  // Home is the screen under every other scene, so it has no entry of its own.
  scenes: [...Object.keys(JURY_SCENES), "home"],

  // In dev the player opens on the scene named in ?jury=.
  startAt(id) {
    const url = new URL(window.location.href);
    url.searchParams.set("jury", id);
    window.history.replaceState(null, "", url);
  },

  // The newest scene that is not on its way out; nothing on top means home.
  onScreen(root) {
    const scenes = [...root.querySelectorAll(".jury-scene")].filter(
      (el) => !el.dataset.exit && !el.hasAttribute("data-burning"),
    );
    const el = scenes[scenes.length - 1] ?? null;
    return { id: el ? [...el.classList].find((name) => name.startsWith("jury-scene--")).slice(12) : "home", el };
  },

  meta: {
    nuclear: { name: "Nuclear", dur: 1.2, what: "The app's burst film plays full screen on the phone.", copy: "No copy" },
    radar: { name: "Radar", dur: 4.0, what: "Mary tilts the phone; the arrow swings from Fling to the lower left, then settles near Forever.", copy: "Shoot your shot / What do you want? / Forever, For Now, Friend, Fling / Continue" },
    seats: { name: "Seats", dur: 3.45, what: "Mary drags the dial from 1 Juror to 3 Jurors; ink squirts from the handle as it lands.", copy: "How many Jurors? / 1 Juror to 3 Jurors / Continue" },
    unseal: { name: "Unseal", dur: 4.3, what: "The juror's side: the sealed envelope opens on its own and Mary's four photos rise out.", copy: "No copy" },
    describe: { name: "Describe", dur: 4.9, what: "Beatrice holds the mic and records how she would describe Mary; her orb breaks into dots.", copy: "How would you describe Mary? / 0:00 / 0:30 / Skip / Continue" },
    reveal: { name: "Reveal", dur: 3.5, what: "The verdict: inferno, skull, x-ray scan, and the button stamped on last.", copy: "Your honor – / The Jury has ruled. / See your Jury profile" },
    approve: { name: "Approve", dur: 5.6, what: "Mary keeps one change, ignores one, and rests on Beatrice's photo. After Reveal, it opens under the burning verdict.", copy: "Do you approve these changes? / Added by, Removed by / Profile updated! / Ignored..." },
    space: { name: "Lonely space", dur: 1.8, what: "The burst film without the burst: only the dust it leaves, drifting.", copy: "No copy" },
    home: { name: "Home", dur: 7.8, what: "The starfield pans under the D-pad, then zooms in to Mary's planet with her jurors in orbit.", copy: "Everyone / Jury logo" },
    upload: { name: "Upload", dur: 4.2, what: "A friend adds three photos of Mary, which land in a fan, then swell a little and fan out wide for a beat before settling back.", copy: "Show off your friends / Skip / Continue" },
    envelope: { name: "Envelope", dur: 4.55, what: "Picks up from Upload: the three photos are still fanned where they landed, jump up and shrink to reveal the open envelope, and drop into it. It shuts, the camera goes in on the seal as it stamps, it spins three fast turns, then shrinks small and flies one figure of eight like a paper plane, slowing to land in the centre as the phone comes back.", copy: "For your eyes only (the seal)" },
  },

  transition(from, to) {
    if (from === "reveal" && to === "approve") return "the burn: a wall of fire crosses the verdict and uncovers it";
    return ENTER_WORDS[SCENE_ENTER[to]] ?? "a hard cut";
  },

  code: {
    scene: (id) =>
      id === "home"
        ? "home, in src/components/works/JuryVisual.jsx"
        : `${id[0].toUpperCase()}${id.slice(1)}Scene, in src/components/works/JuryScenes.jsx`,
    transitions: "SCENE_ENTER and each scene's cue sheet, in src/components/works/JuryScenes.jsx",
  },

  // The stage at half size, shifted so the phone's screen fills a 195 x 428 window.
  thumb: { left: -49, top: -22.5, width: 293, height: 473 },
};
