// The RealTalk film, for Sizzler. Every field is documented at the top of
// films/jury/film.jsx.
import { RT_ORDER, RT_SCENES, RealTalkVisual } from "/Users/nicolemuther/Desktop/nym/src/components/works/RealTalkVisual.jsx";
import "/Users/nicolemuther/Desktop/nym/src/design-system/work-visuals.css";
import "./film.css";

// Scenes that open on a tap in the tab bar change tabs; the rest carry on from
// the screen they start on.
const HOW = {
  learn: "a tap on the Learn tab, then a cross-fade",
  save: "a tap on the Save tab, then a cross-fade",
  spend: "a tap on the Spend tab, then a cross-fade",
  activity: "a tap on the Activity tab, then a cross-fade",
  money: "a tap on the floating transfer button; the page slides up",
};

export default {
  name: "RealTalk",
  stage: { width: 586, height: 946 },
  ground: "#f4f4f2", // the paper of the site's folder view
  Player: RealTalkVisual,
  order: RT_ORDER,
  scenes: Object.keys(RT_SCENES),

  // In dev the player opens on the scene named in ?rt=.
  startAt(id) {
    const url = new URL(window.location.href);
    url.searchParams.set("rt", id);
    window.history.replaceState(null, "", url);
  },

  // The player leaves a marker naming its scene, new each time a scene starts.
  onScreen(root) {
    const el = root.querySelector(".rt-scene");
    return { id: el?.dataset.scene ?? RT_ORDER[0], el };
  },

  meta: {
    learn: { name: "Learn", dur: 2.0, what: "The Learn feed opens on the sponsored talk, then scrolls down to the live rooms.", copy: "Awkwafina shares her 8 biggest money comebacks / Listen in / Resources / LIVE" },
    room: { name: "Room", dur: 4.7, what: "A live room card is tapped; its sheet comes up, Join grows it into the room, the mic passes round, hearts go up, then Leave.", copy: "How to curb spending and lower your daily budget / Join this talk / Speak / Leave" },
    save: { name: "Save", dur: 2.35, what: "The Save tab: the balance counts up to $700, the savings line draws, and the page slides up to Goals.", copy: "Savings / $700.00 / Automatic savings $50.00/mo. / Goals" },
    goal: { name: "Buy a car", dur: 2.1, what: "Buy a car is tapped under Goals; its page pushes in and the progress bar fills, then back.", copy: "Buy a car / $500 of $5,000 / Transfer / Deposit / What to know" },
    spend: { name: "Spend", dur: 2.4, what: "The Spend tab: left-to-spend counts up to $202, the cause bubbles pop in, and the page slides up to the category bars.", copy: "Checking / $202.00 / Left-to-spend this month / 53% Small business ..." },
    causes: { name: "Bubbles", dur: 2.2, what: "The page scrolls back up to the bubbles, then the Women bubble is tapped and the highlight moves from Small business. It stays on the bubbles.", copy: "20% Women / Food & Dining 43% / Travel 20% ..." },
    money: { name: "Move Money", dur: 1.25, what: "Closing whizz, beat 1: the transfer button is hit, Move Money snaps up, $0 runs to $5, Transfer is hit, and it snaps away.", copy: "$5 / Transfer / number pad" },
    activity: { name: "Activity", dur: 1.5, what: "Closing whizz, beat 2: the Activity tab comes up and its rows, then the upcoming bills, stagger in.", copy: "Activity / Instant Karma / Hazel's Coffee / Savings auto-deposit / Upcoming bills" },
    profile: { name: "Profile", dur: 1.05, what: "Closing whizz, beat 3: the avatar is hit, the profile snaps in, then straight back.", copy: "Ester Moon / @esterluna / Overview / Credit score 792" },
    settings: { name: "Settings", dur: 2.7, what: "Closing whizz, last beat: the overflow menu is hit on Activity, Settings snaps up, everything but the card clears off, and the card lifts to the middle and spins to end the film.", copy: "Settings / card: xxxx xxxx xxxx 9948, Ester Moon, VISA" },
  },

  transition(from, to) {
    return HOW[to] ?? "it carries on from the same screen";
  },

  code: {
    scene: (id) => `RT_SCENES.${id} (timing) and its markup, in src/components/works/RealTalkVisual.jsx; styles in src/design-system/work-visuals.css`,
    transitions: "each scene's tap, cut and base in RT_SCENES, in src/components/works/RealTalkVisual.jsx",
  },

  // The stage at half size, shifted so the phone's screen fills a 195 x 428 window.
  thumb: { left: -49, top: -22.5, width: 293, height: 473 },
};
