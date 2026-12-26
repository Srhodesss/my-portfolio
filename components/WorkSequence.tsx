"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { projects } from "@/lib/projects";
import { useAfterIntro } from "@/lib/use-after-intro";

/**
 * Work sequence — the pills and the Projects folder as ONE continuous
 * pinned scroll region, rather than two separate scroll areas.
 *
 * A single ScrollTrigger pins one viewport-sized stage; a scrubbed master
 * timeline carries the user through, in one motion:
 *   1. "I am a…" heading and the six descriptor rows reveal.
 *   2. The rows hold and drift (an autonomous marquee).
 *   3. The pills lift away as the Projects folder rises and resolves in
 *      their place — the same scroll that ends the pills begins the folder.
 *   4. The folder holds, fully revealed and interactive.
 *   5. The whole stage fades to black before the pin releases into Skills.
 *
 * Layered interactions survive the merge: cursor-proximity glow and
 * drag-out on the pills; the folder's open-and-fan hover, the whole
 * folder one link to the Projects page.
 *
 * Reduced motion / no JS: no pin, no timeline — the pills rows and the
 * folder simply sit in normal flow, static and visible (the `seq-live`
 * class that makes the stages overlap is only added by JS when motion is
 * allowed).
 */

/* ---- pills data ---------------------------------------------------- */
const SET_A = [
  "engineer",
  "designer",
  "product manager",
  "design engineer",
  "UX/UI specialist",
  "user researcher",
  "creative",
];
const SET_B = [
  "product specialist",
  "product designer",
  "industrial designer",
  "UX designer",
  "computational designer",
  "craftsman",
  "creative technologist",
];
const SET_C = [
  "systems thinker",
  "problem solver",
  "prototyper",
  "product strategist",
  "CAD modeller",
  "data analyst",
];
const SETS = [SET_A, SET_B, SET_C];

/* The two roles the site actually positions on (CLAUDE.md: "Design
   Engineer | Product Specialist") carry a permanent version of the glow
   every pill already has on cursor proximity — same variable, same
   yellow, just floored instead of resting at 0.

   A floor rather than a value because the proximity loop writes --glow
   as an INLINE style every frame, which would beat any stylesheet rule;
   paint() below takes the max of the two. The CSS rule still matters on
   touch, where no pointermove ever runs and nothing is written inline.

   0.55 is deliberately short of the 1.0 a hovered pill reaches: enough
   to read as lit, not enough to wash out the italic text inside it.
   Keep in sync with .pill[data-glow-base] in globals.css — CSS cannot
   read an attribute as a number, so the value is written in both. */
const GLOW_BASE = 0.55;
const ALWAYS_GLOW = new Set(["design engineer", "product designer"]);

/* Vertical rhythm of the pills stage, in multiples of the pill's own size
   so it holds its proportions across viewports (see the --pill-size
   variable in globals.css). The row COUNT is what absorbs a taller screen,
   not the spacing — previously six rows were centred in whatever space
   there was, so the gap under the heading drifted from 40px at 1512 to
   281px at 2560. */
/* Mirrors the multipliers on .pill-stack in globals.css. The margins are
   read back from the DOM (they resolve to px); these are only needed to
   recover the pill size and the base row gap from them. Keep in sync. */
const BOTTOM_MULT = 1.6;
const GAP_MULT = 1.09;
/* How far the row gap may stretch from that base to swallow the leftover
   space. An integer number of rows almost never divides the available
   height exactly, and the remainder has to go somewhere: spread across
   the gaps it is a few percent and invisible, but left at the foot it was
   showing up as a bottom margin three times the intended one. */
const GAP_TOLERANCE = 0.14;
const MIN_ROWS = 3;
const MAX_ROWS = 9;
/* Ceiling on how far the pills may be scaled up to fill a screen the row
   cap has left short. Past this they stop reading as chips. */
const MAX_PILL = 72;

/* Short definitions shown on the reverse of each pill. Deliberately terse
   so the flip barely changes the pill's width and the row keeps its shape. */
const DEFINITIONS: Record<string, string> = {
  engineer: "makes it actually work",
  designer: "gives form to intent",
  "product manager": "decides what ships, and why",
  "design engineer": "designs it and builds it",
  "UX/UI specialist": "shapes how it feels to use",
  "user researcher": "finds out what people need",
  creative: "makes what wasn't there",
  "product specialist": "knows the product end to end",
  "product designer": "designs the whole experience",
  "industrial designer": "designs objects for manufacture",
  "UX designer": "designs the path through",
  "computational designer": "designs with code and geometry",
  craftsman: "cares how it is made",
  "creative technologist": "prototypes the not-yet-possible",
  "systems thinker": "sees how the parts connect",
  "problem solver": "finds the real problem first",
  prototyper: "builds to learn, fast",
  "product strategist": "aims the work at value",
  "CAD modeller": "draws it to be built",
  "data analyst": "turns numbers into decisions",
};

/* How long a flipped pill stays open before it turns back. */
/* The flip runs as three stages: widen, turn, hold — then the same in
   reverse. Each has its own duration so the sequence can be composed
   without the parts overlapping. Keep FLIP_WIDEN_MS and FLIP_TURN_MS in
   step with the .pill transition durations in globals.css. */
const FLIP_WIDEN_MS = 380;
const FLIP_TURN_MS = 620;
const FLIP_HOLD_MS = 2000;
const GLOW_RADIUS = 260;

/* ---- folder data --------------------------------------------------- */
// Kept to CLAUDE.md's curated five (plus Verdure): the homepage sequence
// excludes NBCUniversal/Hayu work, which /work's Projects index still
// carries at the top. REST_DOC_Y below is sized to this list's length,
// not lib/projects.ts's — keep it in step if it grows.
const DOC_PROJECTS = projects.filter((p) => p.slug !== "tv-tech-info-screen");
const PRESS = { duration: 0.12, ease: "power2.out" } as const;
const REST_DOC_Y = [3, 0, -3, -6, -9, -12];

/* ---- folder hover: motion matched to a reference folder ------------- */
/* Measured frame by frame from the reference (spec and evidence in
   .reanimate/folder/). One progress value q drives the front panel:
   q = 0 closed, q = 1 open. The reference's curves run on q, and q is
   mapped to an angle by frontAngle() below. */

/* Front, hover in: a damped spring. Fitted to the reference first
   (decay 10.1, freq 21.7: damping ratio 0.42, ~23% / 11px overshoot),
   then softened to ratio 0.566 at the same natural frequency (stiffness
   573, damping 27.1) — about half the overshoot (~12% / 5.5px of top
   edge travel), settled by ~250ms. OPEN_S just contains the settle. */
const SPRING_DECAY = 13.54; // 1/s
const SPRING_FREQ = 19.74; // damped angular frequency, rad/s
const OPEN_S = 0.6;
const springEase = (p: number) => {
  const t = p * OPEN_S;
  return (
    1 -
    Math.exp(-SPRING_DECAY * t) *
      (Math.cos(SPRING_FREQ * t) +
        (SPRING_DECAY / SPRING_FREQ) * Math.sin(SPRING_FREQ * t))
  );
};

/* Cards, desktop. At rest they sit deep in the folder: only a sliver of
   each top edge shows above the front (the front card REST_SLIVER of its
   own height, each card behind it REST_STEP more). Measured against the
   front at runtime, because WebKit and Blink size the cards differently
   (aspect-ratio with % padding: 380px vs 356px tall at 1440×900).

   On hover every card is the same size (the CSS stack's per-card scale is
   dropped) and they rise by the same amount as the folder opens, fanning
   evenly like a hand of cards: back card on the left, front card on the
   right, rotations spaced evenly from -FAN_MAX_DEG to +FAN_MAX_DEG, each
   pivoting on its own bottom edge, tops spaced FAN_SPACING of a card
   width apart. That spacing is the most the fan can take while the part
   of every card below the open front's top edge stays inside the front's
   outline (±8° and a 474px card in a 560px front leave ~21px a card).
   They start from the centre outwards, one after another.

   No overshoot: a long, soft landing. */
const REST_SLIVER = 0.018;
const REST_STEP = 0.012;
const FAN_MAX_DEG = 8;
const FAN_SPACING = 0.045; // of card width, between neighbouring tops
const FAN_START_ORDER = [2, 3, 1, 4, 0, 5]; // fan positions, centre out
const RISE_S = 0.8;
const RISE_EASE = "power3.out";
const RISE_STAGGER = 0.045;

/* Carousel, while hovered. The cards circulate THROUGH the folder: the
   front card slides down into the pocket, straightening as it goes, and
   the next one is simply there behind it; once it is completely hidden by
   the folder front it moves to the back of the stacking order, and rises
   again behind the others. Nothing fades and nothing jumps the stack —
   the folder itself hides the change. One shared phase drives every card,
   one slot apart, at a constant rate; only start and stop ease.

   LOOP_S      one full loop of all the cards — the speed knob
   RAMP_S      ease up to full speed once the fan has landed
   POCKET_GAP  how far (px) the hidden card's top stays below the open
               front's top edge. A card is taller than the pocket, so it
               also draws in slightly on the way down (about 0.85 at the
               deepest point, out of sight) rather than poke out below.
   SHADE       black overlay opacity per slot, the CSS stack's darkening */
const LOOP_S = 13;
const RAMP_S = 1.2;
const POCKET_GAP = 14;

/* Life inside the loop, both faded in and out with the loop's own speed:
   DRIFT / ZOOM  over the last two slots of travel (the front card and
                 the one it uncovers; the rest are hidden) each picture glides DRIFT % either side of centre within its
                 frame while easing from 1 + ZOOM down to its true size
   LEAN_*        the fan leans toward the cursor, nearest card most
   LEAN_S        how long the lean takes to catch up */
const DRIFT = 4;
const ZOOM = 0.1;
const LEAN_X = 14; // px
const LEAN_Y = 5; // px
const LEAN_DEG = 1.2;
const LEAN_S = 0.22;
const SHADE = [0, 0.14, 0.26, 0.38, 0.5, 0.6];

/* Hover out: one glide. From wherever each card is, it straightens, comes
   to centre and sinks to rest in a single eased move, and the front closes
   over the second half of it. */
const DROP_S = 0.6;
const SHUT_S = 0.42;
const SHUT_AT = 0.26;

/* How far the cards rise from their deep resting place: a
   proportion of the folder's own height, capped, and held back only
   where the screen is too short to keep MIN_CLEARANCE above the highest
   card. 0.48 / 224 from the deep resting place (was 0.19 / 87 from the
   shallow stack); the fan's rotated corners make MIN_CLEARANCE the
   binding limit on shorter screens. */
const RISE_RATIO = 0.48;
const MAX_RISE = 224;
const MIN_CLEARANCE = 40;

/* The reference front rests already tipped 20° toward the viewer and
   opens to 35°; this one rests flat. Copying the angles would barely
   move a flat panel's top edge, so frontAngle() returns the angle that
   drops this panel's top edge by the same fraction of its height as the
   reference's at the same q. Projected top edge, as a fraction of the
   panel's height, for a tilt of `deg` under perspective k × height: */
const topEdge = (deg: number, k: number) => {
  const a = (deg * Math.PI) / 180;
  return (Math.cos(a) * k) / (k - Math.sin(a));
};
const REF_REST_DEG = 20;
const REF_SWING_DEG = 15;
const REF_K = 8.38; // reference perspective ÷ front height (2000 / 238.6)
const REF_TOP_REST = topEdge(REF_REST_DEG, REF_K);
const frontAngle = (q: number, k: number) => {
  if (q <= 1e-4) return 0;
  const target =
    1 - (REF_TOP_REST - topEdge(REF_REST_DEG + REF_SWING_DEG * q, REF_K));
  // Tilting a flat panel toward the viewer first lifts its top edge a
  // hair (perspective) before dropping it; search only past that peak,
  // at asin(1/k), where the edge falls monotonically.
  let lo = (Math.asin(1 / k) * 180) / Math.PI;
  let hi = 89;
  for (let n = 0; n < 24; n++) {
    const mid = (lo + hi) / 2;
    if (topEdge(mid, k) > target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
};

export default function WorkSequence() {
  const rootRef = useRef<HTMLElement>(null);
  const pinRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const marqueeRef = useRef<gsap.core.Tween[]>([]);
  // Row/copy measurement below is plain DOM reads — cheap, and needed
  // immediately for correct static layout either way, so it's left
  // running on mount regardless. What actually waits is the GSAP/
  // ScrollTrigger work further down: the master pinned timeline building
  // a 420%-viewport ScrollTrigger is the single heaviest thing this
  // component does, and ScrollTrigger's own refresh forces a synchronous
  // layout pass across the page to measure it — see lib/use-after-intro
  // for why that matters here specifically.
  const afterIntro = useAfterIntro();

  /* How many times each row's set is repeated. The marquee slides by
     exactly one set and loops, so at the end of a cycle the content only
     reaches (copies - 1) sets from the row's origin — anything less than
     the viewport width and the tail of the row runs out mid-screen and a
     gap opens. Two copies was enough at 1512 (one set spans 1.26 screens)
     but not at 2560, where a set covers 0.75 of the screen and the wrap
     showed a 628px hole. Measured rather than guessed, because the set
     widths differ and the pills scale with the viewport. */
  const [copies, setCopies] = useState(2);

  /* How many rows the stage has room for, so the gap above the first row
     and below the last stay put and the extra height goes into more rows.
     More rows is also fewer repeats on screen at once, which pushes the
     marquee's repetition further out of sight. */
  const [rowCount, setRowCount] = useState(6);

  useLayoutEffect(() => {
    const measure = () => {
      const stage = document.querySelector<HTMLElement>(".pills-stage");
      const heading = document.querySelector<HTMLElement>(".pills-heading");
      const row = document.querySelector<HTMLElement>(".pill-row");
      const stack = document.querySelector<HTMLElement>(".pill-stack");
      if (!stage || !heading || !row || !stack) return;

      /* Read the gaps off the stack's resolved margins, NOT off
         --pill-size: getPropertyValue returns a custom property's
         *specified* token, so it comes back as the literal string
         "clamp(20px, 2.6vw, 40px)" and parseFloat gives NaN. The margins
         are declared in terms of that variable and do resolve to px. */
      /* Always measure against the UNSCALED pill size. The branch below may
         have grown it on a previous pass, and reading that back would make
         nine rows look like a natural fit, which removes the growth, which
         makes ten rows fit again — it oscillates. Drop the override first
         and read the base the stylesheet specifies. */
      stage.style.removeProperty("--pill-size");
      const stackCS = getComputedStyle(stack);
      const topGap = parseFloat(stackCS.marginTop) || 0;
      const bottomGap = parseFloat(stackCS.marginBottom) || 0;
      const rowH = row.getBoundingClientRect().height;
      if (!rowH || !bottomGap) return;

      // rowGap is written back below, so the base has to come from a value
      // this effect never touches: the margin, which is the same multiple
      // of --pill-size.
      const pillSize = bottomGap / BOTTOM_MULT;
      const baseGap = pillSize * GAP_MULT;

      const padTop = parseFloat(getComputedStyle(stage).paddingTop) || 0;
      const headH = heading.getBoundingClientRect().height;
      // Neither window.innerHeight nor visualViewport.height is safe to
      // fit a fixed row COUNT to: on Chrome for iOS the bottom URL bar is
      // a true overlay that shows/hides as the reader scrolls, so both
      // values change live, mid-gesture — direction-dependent (whatever
      // the bar's state happened to be at the exact moment this last
      // ran), confirmed by it being right scrolling up into this section
      // but not scrolling down. A row count is a one-time decision, so it
      // has to be sized to the SMALLEST the visible area can ever be
      // (bar fully shown), not whatever it happens to be right now — the
      // same guarantee CSS svh units give layout, read here into JS with
      // a throwaway probe since there's no direct API for it. Worst case
      // this leaves a little unused space once the bar hides; it never
      // commits to a row the bar can then cover.
      const probe = document.createElement("div");
      probe.style.cssText =
        "position:fixed;top:0;left:0;height:100svh;width:0;visibility:hidden;pointer-events:none;";
      document.body.appendChild(probe);
      const svh = probe.getBoundingClientRect().height;
      document.body.removeChild(probe);
      const viewportH = svh || window.innerHeight;
      const free = viewportH - padTop - headH - topGap - bottomGap;

      // Nearest, not floor: it halves the worst-case leftover before the
      // gaps have to take it up.
      const n = Math.round((free + baseGap) / (rowH + baseGap));
      if (!Number.isFinite(n)) return;
      let next = Math.max(MIN_ROWS, Math.min(MAX_ROWS, n));

      // Nearest-rounding can still commit to one row more than the gap
      // tolerance below is actually able to compress far enough to fit —
      // on some phone heights that's a real, reported bottom-row clip,
      // not just a worst-case-leftover trade-off. Back off a row at a
      // time until even the minimum allowed gap fits, so this can never
      // commit to a row count the stage doesn't have room for.
      const minGap = baseGap * (1 - GAP_TOLERANCE);
      while (next > MIN_ROWS && next * rowH + (next - 1) * minGap > free) {
        next -= 1;
      }

      /* Past the cap there is more height than nine rows of this size can
         fill, so grow the pills instead of adding a tenth row. Everything
         in the stage is a multiple of --pill-size — the row height, the
         gaps between rows, and the clearances above and below — so the
         whole column can be solved for in one step:
             available = P * (TOP + BOTTOM + n*rowRatio + (n-1)*GAP_MULT)
         with rowRatio measured rather than assumed, since the pill's own
         padding and border are part of its height. */
      if (n > MAX_ROWS) {
        const rowRatio = rowH / pillSize;
        const available = viewportH - padTop - headH;
        const denom =
          1 + BOTTOM_MULT + next * rowRatio + (next - 1) * GAP_MULT;
        const grown = Math.min(MAX_PILL, available / denom);
        if (grown > pillSize + 0.5) {
          stage.style.setProperty("--pill-size", `${grown.toFixed(2)}px`);
        }
      }

      // Share the remainder across the gaps, within tolerance.
      if (next > 1) {
        const exact = (free - next * rowH) / (next - 1);
        const hi = baseGap * (1 + GAP_TOLERANCE);
        stack.style.rowGap = `${Math.max(minGap, Math.min(hi, exact)).toFixed(2)}px`;
      }
      if (next !== rowCount) setRowCount(next);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
    // afterIntro: this reads window.innerHeight, and the first call above
    // runs immediately at mount, deliberately not waiting for afterIntro
    // (see the comment on that hook above — this measurement is cheap
    // and needed for correct static layout either way). On a phone that
    // first read happens while the scripture intro's fixed-position
    // overlay is still covering the screen, before the reader has
    // scrolled at all — not necessarily the same innerHeight Safari
    // settles on once they actually reach the pills, if the browser's
    // own chrome is in a different state by then. Nothing was re-running
    // this after that point; a resize doesn't fire just because the
    // overlay was removed. Re-measuring once afterIntro flips catches
    // that case without changing the deliberate immediate-mount call.
  }, [rowCount, copies, afterIntro]);

  const rows = Array.from(
    { length: rowCount },
    (_, i) => SETS[i % SETS.length],
  );

  useLayoutEffect(() => {
    const measure = () => {
      const rows = Array.from(
        document.querySelectorAll<HTMLElement>(".pill-row"),
      );
      if (!rows.length) return;
      let needed = 2;
      for (const row of rows) {
        const gap = parseFloat(getComputedStyle(row).columnGap) || 0;
        // The row is mid-marquee, so read the laid-out width, not the box.
        const unit = (row.scrollWidth + gap) / copies;
        // Cover the viewport plus a cushion. Sized exactly, the margin can
        // land near zero when the viewport is just under a whole number of
        // sets — 1728 came out with 10px to spare, which a sub-pixel
        // rounding or a resize mid-cycle could still open.
        if (unit > 0) {
          needed = Math.max(
            needed,
            Math.ceil((window.innerWidth + 160) / unit) + 1,
          );
        }
      }
      // A ceiling purely as a guard against a pathological measurement;
      // 6 copies covers a 5 x set-width viewport.
      needed = Math.min(needed, 6);
      if (needed !== copies) setCopies(needed);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [rowCount, copies]);

  /* Growing or shrinking the pill stack changes this section's height,
     and every ScrollTrigger below it — the Skills/Contact handoff above
     all — has already measured its start and end against the old page.
     Without this the handoff sat permanently at its end state on any
     viewport where the row count moved off the server-rendered six, which
     left the whole Skills section stuck at opacity 0 on phones. */
  useEffect(() => {
    if (!afterIntro) return;
    gsap.registerPlugin(ScrollTrigger);
    const id = requestAnimationFrame(() => ScrollTrigger.refresh());
    return () => cancelAnimationFrame(id);
  }, [rowCount, copies, afterIntro]);

  /* ---- master pinned timeline -------------------------------------- */
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!afterIntro) return;
    const root = rootRef.current!;
    root.classList.add("seq-live");
    gsap.registerPlugin(ScrollTrigger);

    const ctx = gsap.context(() => {
      const pillsStage = root.querySelector<HTMLElement>(".pills-stage")!;
      const projStage = root.querySelector<HTMLElement>(".projects-stage")!;
      const blackout = root.querySelector<HTMLElement>(".seq-blackout")!;
      const heading = root.querySelector<HTMLElement>(".pills-heading")!;
      const rows = gsap.utils.toArray<HTMLElement>(".pill-row");
      const word = root.querySelector<HTMLElement>(".work-bg-word")!;
      const folder = root.querySelector<HTMLElement>(".work-folder")!;
      const caption = root.querySelector<HTMLElement>(".seq-caption")!;

      // Starting states for the second half.
      gsap.set(projStage, { autoAlpha: 0 });
      gsap.set(folder, { scale: 0.9, y: 40 });
      gsap.set(caption, { autoAlpha: 0, y: 12 });
      gsap.set(blackout, { autoAlpha: 0 });
      gsap.set(word, { color: "rgba(160,160,160,0.10)" });

      const tl = gsap.timeline({
        defaults: { ease: "none" },
        scrollTrigger: {
          trigger: pinRef.current,
          start: "top top",
          end: "+=420%",
          scrub: true,
          pin: pinRef.current,
          anticipatePin: 1,
          /* This pin inserts ~3500px of spacer, so every trigger below it
             depends on it having been measured first. ScrollTrigger
             refreshes in creation order by default, and because this
             timeline is rebuilt whenever the row count changes it ends up
             recreated AFTER the section handoffs — which then computed
             their positions as if the spacer were not there, collapsing
             them by exactly the pin's length. The Skills/Contact handoff
             landed permanently past its end, so Skills sat at opacity 0
             for the whole section on any viewport where the row count
             moved off six. A higher priority refreshes this one first,
             whatever order things were created in. */
          refreshPriority: 1,
        },
      });

      // 1 — pills reveal
      tl.fromTo(heading, { autoAlpha: 0, y: 44 }, { autoAlpha: 1, y: 0, duration: 10, ease: "power2.out" }, 0);
      // The stagger closes up as rows are added, so the whole reveal still
      // lands inside the same window whatever the row count.
      const step = Math.min(7, 56 / Math.max(1, rows.length - 1));
      rows.forEach((row, i) => {
        tl.fromTo(
          row,
          { autoAlpha: 0, y: 80 },
          { autoAlpha: 1, y: 0, duration: 16, ease: "power2.out" },
          8 + i * step,
        );
      });

      // 2 — hold while the marquee drifts
      tl.to({}, { duration: 34 }, 100);

      // 3 — the pills fade ALL the way out to black first (ending at 166),
      // the stage rests on black, and only then does Projects begin. The
      // two stages never overlap.
      tl.to(pillsStage, { autoAlpha: 0, y: -50, duration: 34, ease: "power1.in" }, 132);

      // A beat of pure black between the two stages.
      tl.to({}, { duration: 12 }, 166);

      // 4 — Projects resolves out of the black
      tl.to(projStage, { autoAlpha: 1, duration: 34, ease: "power1.out" }, 178);
      tl.to(folder, { scale: 1, y: 0, duration: 50, ease: "power2.out" }, 178);
      // A discrete step, not a scrubbed tween — confirmed to be a real,
      // recurring (not one-time) cost: `color` isn't a compositor
      // property, so tweening it continuously across 64 timeline units
      // repainted this ~23vw-wide element on every scrubbed scroll
      // frame for the whole time the folder is resolving, every single
      // pass through this range. A two-copy opacity-crossfade avoided
      // the repaint but introduced its own visible fringing at this
      // size (two overlapping anti-aliased text layers), so this settles
      // for a single repaint at one committed point instead — `tl.set`
      // on a scrub timeline still reverses cleanly on scroll-up, back to
      // whatever was active before this position.
      tl.set(word, { color: "rgba(255,107,53,0.30)" }, 210);
      tl.to(caption, { autoAlpha: 1, y: 0, duration: 26, ease: "power1.out" }, 220);

      // 5 — hold the folder, fully revealed
      tl.to({}, { duration: 46 }, 246);

      // 6 — fade the whole stage to black before releasing into Skills.
      // The Projects stage itself is taken to zero as well, so nothing of
      // it is still rendered when Skills starts arriving underneath.
      tl.to(blackout, { autoAlpha: 1, duration: 36, ease: "power1.inOut" }, 296);
      tl.to(projStage, { autoAlpha: 0, duration: 30, ease: "power1.in" }, 300);
    }, rootRef);

    return () => {
      ctx.revert();
      root.classList.remove("seq-live");
    };
  }, [rowCount, copies, afterIntro]);

  /* ---- autonomous marquee (independent of scroll) ------------------ */
  /* Depends on rowCount as well as copies. It used to list only copies,
     so when the measured row count rose from the server-rendered 6 to
     whatever fits, the rows added afterwards never got a tween — every
     row past the sixth simply sat still. That looked like a viewport
     condition on small screens, but it was the dependency list. */
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!afterIntro) return;
    const ctx = gsap.context(() => {
      const SPEED = 42; // px / second
      marqueeRef.current = [];
      gsap.utils.toArray<HTMLElement>(".pill-row").forEach((row, i) => {
        /* The loop distance is the distance between a pill and the copy of
           itself one set later — measured, not derived. Computing it as
           (scrollWidth + gap) / copies looks equivalent but scrollWidth is
           an integer while the true period is fractional, and the error
           does not divide out: the seven-pill rows were wrapping 9.4px
           short of their own content, which is a visible snap on every
           cycle. Reading two slots directly is exact. */
        const slots = row.querySelectorAll<HTMLElement>(".pill-slot");
        const setLen = slots.length / copies;
        if (!slots.length || !Number.isInteger(setLen)) return;
        const shift =
          slots[setLen].getBoundingClientRect().left -
          slots[0].getBoundingClientRect().left;
        if (!(shift > 0)) return;
        /* The seam. `repeat: -1` on a fromTo does not loop a value, it
           RESTARTS a tween: at the end of each cycle GSAP tears the tween
           back to its start, re-records the start value and begins again.
           -shift and 0 are the same position visually, so the jump itself
           is invisible, but the restart costs a frame of bookkeeping and
           that is the stutter — once per cycle, always at the same point.
           A modifier makes the rendered value continuous instead: x keeps
           climbing and is wrapped into the row's own [-shift, 0] range on
           the way out, so whatever the tween does at its boundary never
           reaches the screen. This is GSAP's documented seamless-loop
           pattern, not a workaround.
           Both directions traverse the same range, so one wrap serves
           both; the relative "+=" / "-=" keeps each row's direction. */
        const wrapX = (v: number) => {
          const m = v % shift;
          return m > 0 ? m - shift : m;
        };
        marqueeRef.current.push(
          gsap.fromTo(
            row,
            { x: i % 2 ? -shift : 0 },
            {
              x: i % 2 ? `+=${shift}` : `-=${shift}`,
              duration: shift / SPEED,
              ease: "none",
              repeat: -1,
              modifiers: { x: gsap.utils.unitize(wrapX) },
            },
          ),
        );
      });
    }, rootRef);

    // This section pins for ~420% of scroll, and the pills only occupy
    // the first third or so of that before fading to visibility:hidden
    // behind the Projects folder — but this marquee, independent of
    // scroll, kept computing and writing a transform to every row for
    // the entire pinned range regardless, real work on every frame with
    // nothing on screen to show for it, stacked directly on top of the
    // folder's own scroll-scrubbed animation for most of the section's
    // length. Pausing it once pills-stage is actually hidden (and
    // resuming, seamlessly — pause/play preserve a tween's progress)
    // removes that without changing how the loop itself looks or feels.
    //
    // This used to poll on every scroll event across the ENTIRE pinned
    // range via a scroll listener + rAF, including the whole time the
    // reader is looking at the folder — a getComputedStyle() read every
    // frame for a check that, once past the pills, never has anything
    // new to report. GSAP's autoAlpha writes pills-stage's opacity and
    // visibility as inline styles, so a MutationObserver on that one
    // attribute reacts only at the two moments that actually matter
    // (hiding, showing again on scroll-up) instead of continuously
    // guessing whether anything changed.
    const pillsStage = rootRef.current?.querySelector<HTMLElement>(".pills-stage");
    let hidden = false;
    const checkVisibility = () => {
      if (!pillsStage) return;
      const nowHidden = getComputedStyle(pillsStage).visibility === "hidden";
      if (nowHidden === hidden) return;
      hidden = nowHidden;
      marqueeRef.current.forEach((tw) => (hidden ? tw.pause() : tw.play()));
    };
    checkVisibility();
    let observer: MutationObserver | null = null;
    if (pillsStage) {
      observer = new MutationObserver(checkVisibility);
      observer.observe(pillsStage, { attributes: true, attributeFilter: ["style"] });
    }

    return () => {
      observer?.disconnect();
      ctx.revert();
    };
  }, [rowCount, copies, afterIntro]);

  /* ---- pre-warm the folder's cover images --------------------------- */
  /* `loading="eager"` above only moves up when the FETCH starts — it says
     nothing about when the browser actually decodes the bytes into a
     paintable bitmap, which most browsers still do lazily, on demand, at
     first paint. With several stacked sheet covers all needing that at
     once, right as the folder scales into view, that's a real decode
     cost landing in the same frames as the scroll-scrubbed reveal —
     exactly a first-scroll-only hitch, gone once each image is decoded
     and cached. HTMLImageElement.decode() forces it to happen now,
     during the same idle window afterIntro already waits for, instead of
     on demand during the reader's first scroll. */
  useEffect(() => {
    if (!afterIntro) return;
    const root = rootRef.current;
    if (!root) return;
    root.querySelectorAll<HTMLImageElement>(".folder-doc img").forEach((img) => {
      img.decode?.().catch(() => {});
    });
  }, [afterIntro]);

  /* ---- proximity glow ---------------------------------------------- */
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Mouse only. A touch device has no hover position to be near, and
    // pointermove still fires there on every tap and scroll gesture — so
    // this was measuring every pill on the page to light nothing. Same
    // gate the custom cursor already uses.
    if (!window.matchMedia("(pointer: fine)").matches) return;
    const root = rootRef.current!;
    let raf = 0;
    let px = -1e9;
    let py = -1e9;
    const paint = () => {
      raf = 0;
      root.querySelectorAll<HTMLElement>(".pill").forEach((pill) => {
        const r = pill.getBoundingClientRect();
        const dx = r.left + r.width / 2 - px;
        const dy = r.top + r.height / 2 - py;
        const d = Math.hypot(dx, dy);
        const g = d > GLOW_RADIUS ? 0 : (1 - d / GLOW_RADIUS) ** 2;
        // Never dim the always-lit pills below their floor. dataset is a
        // plain property read — no layout, which matters on a per-frame
        // path like this one.
        const base = pill.dataset.glowBase
          ? parseFloat(pill.dataset.glowBase)
          : 0;
        pill.style.setProperty("--glow", Math.max(base, g).toFixed(3));
      });
    };
    const onMove = (e: PointerEvent) => {
      px = e.clientX;
      py = e.clientY;
      if (!raf) raf = requestAnimationFrame(paint);
    };
    const onLeave = () => {
      px = py = -1e9;
      if (!raf) raf = requestAnimationFrame(paint);
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  /* ---- click a pill to flip it, pausing the rows ------------------- */
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // Mouse only, same gate as the proximity glow below. A tap has no
    // hover-exit: the flip could open, pause the marquee, and never get
    // the close it depends on, and on a phone the pill fills enough of
    // the screen that an ordinary scroll gesture starting on one would
    // read as this click instead — never attach any of it on a touch
    // device, don't just leave it unreachable.
    if (!window.matchMedia("(pointer: fine)").matches) return;
    const root = rootRef.current!;
    const cleanups: (() => void)[] = [];
    let openPill: HTMLElement | null = null;

    // The marquee tweens are registered on mount; pausing them holds the
    // rows still for long enough to read the definition.
    const setPaused = (paused: boolean) => {
      marqueeRef.current.forEach((tw) => (paused ? tw.pause() : tw.play()));
    };

    /* The open/close sequence runs in stages rather than all at once:
       the pill widens to fit its definition, THEN turns; on the way back
       it turns first and only then shrinks. Doing both together made the
       pill appear to grow sideways mid-rotation, which read as one
       muddled movement instead of two clear ones. */
    // Per-pill, not one shared list: close() on a newly-clicked pill used
    // to clear a single array every pill's open()/close() pushed into, so
    // switching pills fast enough (before the previous one's own delayed
    // cleanup had fired) wiped that pill's still-pending timers too — its
    // clear() (which resets the pinned width and dataset) never ran,
    // leaving it stuck mid-transition, showing its flipped back face
    // alongside whichever pill opened next. Confirmed as a real race
    // condition by reading the sequencing, not observed directly.
    const timersByPill = new WeakMap<HTMLElement, number[]>();
    const after = (pill: HTMLElement, ms: number, fn: () => void) => {
      const list = timersByPill.get(pill) ?? [];
      list.push(window.setTimeout(fn, ms));
      timersByPill.set(pill, list);
    };
    const clearStages = (pill: HTMLElement) => {
      (timersByPill.get(pill) ?? []).forEach((id) => window.clearTimeout(id));
      timersByPill.delete(pill);
    };

    /* The definition is out of flow so it cannot stretch the resting
       pill, which means the pill has to be told how wide to become when
       it turns. Measuring the back face directly keeps the two in step
       whatever the definition says. */
    const targetWidth = (pill: HTMLElement) => {
      const back = pill.querySelector<HTMLElement>(".pill-face-back");
      if (!back) return null;
      const cs = getComputedStyle(pill);
      const pad =
        parseFloat(cs.paddingLeft) +
        parseFloat(cs.paddingRight) +
        parseFloat(cs.borderLeftWidth) +
        parseFloat(cs.borderRightWidth);
      return Math.ceil(back.scrollWidth + pad);
    };

    /* Reverse of the opening sequence: turn back, then shrink. The
       resting width is pinned in pixels first, because a transition from
       a pixel width to `auto` does not animate — it would snap. */
    const close = () => {
      const pill = openPill;
      if (!pill) return;
      clearStages(pill);
      openPill = null;
      const rest = pill.dataset.restWidth;
      const clear = () => {
        pill.style.width = "";
        delete pill.dataset.restWidth;
      };

      if (pill.dataset.shrinks === "true") {
        // Mirror of the opening order: give the width back first, so the
        // pill is its full size again before it turns.
        if (rest) pill.style.width = `${rest}px`;
        after(pill, FLIP_WIDEN_MS, () => {
          pill.classList.remove("pill-flipped");
          after(pill, FLIP_TURN_MS + 40, clear);
        });
      } else {
        pill.classList.remove("pill-flipped");
        after(pill, FLIP_TURN_MS, () => {
          if (rest) pill.style.width = `${rest}px`;
          after(pill, FLIP_WIDEN_MS + 40, clear);
        });
      }
      setPaused(false);
    };

    const open = (pill: HTMLElement) => {
      openPill = pill;
      setPaused(true);
      /* Pin the resting width in pixels FIRST, flush it, and only then
         set the target.

         The expand used to snap while the return eased, despite both
         using the same curve: opening went from `width: auto` to a pixel
         value, and a transition cannot interpolate from `auto` — the
         browser jumps straight to the end. Closing was px to px, which
         is why only that half looked right. Giving the open leg a
         concrete start value makes the two symmetrical. */
      const rest = Math.ceil(pill.getBoundingClientRect().width);
      pill.dataset.restWidth = String(rest);
      pill.style.width = `${rest}px`;
      // Force the pinned width to be committed before changing it, so
      // the two values land in separate style recalculations.
      void pill.offsetWidth;

      /* Order depends on which way the pill is about to resize.

         Most definitions are longer than their label, so the pill widens
         to make room and then turns. A few are SHORTER — "computational
         designer" is the clear case, a 339px label against a 276px
         definition — and for those the same order read backwards: the
         pill contracted before there was anything to explain why. Those
         turn first, then close the gap. */
      const wide = targetWidth(pill);
      const shrinks = wide !== null && wide < rest;
      pill.dataset.shrinks = shrinks ? "true" : "false";

      if (shrinks) {
        pill.classList.add("pill-flipped");
        after(pill, FLIP_TURN_MS, () => {
          if (wide) pill.style.width = `${wide}px`;
          after(pill, FLIP_WIDEN_MS + FLIP_HOLD_MS, close);
        });
      } else {
        if (wide) pill.style.width = `${wide}px`;
        after(pill, FLIP_WIDEN_MS, () => {
          pill.classList.add("pill-flipped");
          after(pill, FLIP_TURN_MS + FLIP_HOLD_MS, close);
        });
      }
    };

    const pills = Array.from(root.querySelectorAll<HTMLElement>(".pill"));
    pills.forEach((pill) => {
      const onClick = () => {
        if (openPill === pill) {
          close();
          return;
        }
        if (openPill) close();
        open(pill);
      };
      pill.addEventListener("click", onClick);
      cleanups.push(() => pill.removeEventListener("click", onClick));
    });

    return () => {
      pills.forEach((pill) => clearStages(pill));
      cleanups.forEach((fn) => fn());
      setPaused(false);
    };
  }, []);

  /* ---- folder spring hover ----------------------------------------- */
  useEffect(() => {
    // Reduced motion keeps the hover, minus the motion: the fan is set
    // instantly and the stack never rotates (see open/close).
    const rm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Mouse only — same gate as the proximity glow above, and for the
    // same reason. pointerenter/pointerleave fire for touch too, and
    // .work-folder sits at a fixed screen position under
    // .seq-live .projects-stage (position:absolute; inset:0 — both
    // stages are stacked on the same rectangle the whole time, only
    // visibility separates them), exactly where a scrolling thumb often
    // rests. The instant the scrub timeline made it hit-testable
    // (visibility:visible) mid-scroll, a stray pointerenter under a
    // stationary finger started a measurement pass and a full hover
    // tween on top of the scrub timeline's own writes to the same
    // element — the reported "juddery first time, smooth after" shape.
    // The click-to-open-then-navigate behaviour below still has to work
    // on touch, so only the hover/press listeners stay behind this gate
    // — the click handler is attached unconditionally further down.
    const fine = window.matchMedia("(pointer: fine)").matches;
    if (!afterIntro) return;
    const root = rootRef.current!;
    const folder = root.querySelector<HTMLElement>(".work-folder")!;
    const front = root.querySelector<HTMLElement>(".folder-front")!;
    const docs = Array.from(root.querySelectorAll<HTMLElement>(".folder-doc"));
    // .folder-front's CSS fallback transition (for no-JS/reduced-motion)
    // is scoped to stand down under .spring-on — wire it up now that JS
    // is actually driving the spring, so GSAP's own tween on the same
    // rotateX isn't also being re-eased by an independent CSS transition
    // underneath it. That double-easing was part of what read as lag.
    root.classList.add("spring-on");
    let pressed = false;

    /* The CSS stacks the sheets with `translate(-50%, -12%)` and friends
       (what no-JS, reduced-motion and touch visitors see). GSAP parses
       those percentages into px, so hand them to the percentage channels
       instead: xPercent keeps each card centred at any size, and x / y /
       rotation are then free for the rest position and the fan. */
    gsap.set(docs, {
      x: 0,
      xPercent: -50,
      y: 0,
      yPercent: (i: number) => REST_DOC_Y[i],
    });

    /* Front panel: progress q drives the angle (see frontAngle). k is
       this folder's perspective over the panel's height, read live so it
       tracks the CSS. */
    const state = { q: 0 };
    const k = () =>
      parseFloat(getComputedStyle(folder).perspective) / front.offsetHeight || 20;
    const applyFront = () => {
      gsap.set(front, { rotateX: -frontAngle(state.q, k()) });
    };
    let closeTl: gsap.core.Timeline | null = null;
    let over = false;

    /* Deep resting place (desktop only; touch keeps the CSS stack). Per
       viewport size, measured with the front closed and the cards
       straight; the folder's own scroll-in scale is divided out. */
    let restY = docs.map(() => 0);
    /* Carousel state: phase advances 1 per slot of travel. Card i sits
       at loop position N - i + phase; at a whole phase it rests in slot
       slotOf(i). Carries over between hovers. */
    const N = docs.length;
    const car = { phase: 0, speed: 0 };
    const mod = (a: number, n: number) => ((a % n) + n) % n;
    const slotOf = (i: number) => mod(i - Math.round(car.phase), N);
    let restAt = "";
    const measureRest = () => {
      const key = `${window.innerWidth}x${window.innerHeight}`;
      if (!fine || key === restAt || !docs.length) return;
      gsap.set(docs, {
        y: 0,
        yPercent: 0,
        rotation: 0,
        x: 0,
        scale: 1,
        transformOrigin: "50% 100%",
        // Own compositor layer per card (translate3d): Safari otherwise
        // repaints a turned image every frame, which reads as shimmer and
        // stepping at slow speeds.
        force3D: true,
      });
      const sc = folder.getBoundingClientRect().width / folder.offsetWidth || 1;
      const frontTop = front.getBoundingClientRect().top;
      const unit = docs[0].offsetHeight * sc;
      restY = docs.map((d, i) => {
        const want = frontTop - unit * (REST_SLIVER + REST_STEP * i);
        return (want - d.getBoundingClientRect().top) / sc;
      });
      gsap.set(docs, { y: (i: number) => restY[slotOf(i)] });
      restAt = key;
    };
    measureRest();

    /* Slots, front (0) to back (last). A card takes its slot's fan pose,
       rest depth, stacking order and shade. Fan: slot 0 is the right-most
       card, the back slot the left-most, so the overlap reads as a hand.
       All cards share one layout box, so slot poses don't depend on which
       card fills them. */
    const last = docs.length - 1;
    const shades = docs.map((d) => d.querySelector<HTMLElement>(".folder-doc-shade")!);
    const arts = docs.map((d) => d.querySelector<HTMLElement>(".folder-doc-art")!);
    // Only a drifting picture gets its own layer: six at once drop frames.
    if (fine && !rm) gsap.set(arts, { force3D: false });
    const drifting = arts.map(() => false);
    const setDrifting = (i: number, on: boolean) => {
      if (drifting[i] === on) return;
      drifting[i] = on;
      arts[i].style.willChange = on ? "transform" : "";
    };
    const fanPos = (s: number) => last - s;
    const fanRot = (s: number) =>
      last ? -FAN_MAX_DEG + (2 * FAN_MAX_DEG * fanPos(s)) / last : 0;
    // Shift each card so the TOPS land evenly spaced; rotation about the
    // bottom edge has already moved its top by height × sin(angle).
    const fanX = (s: number) =>
      (fanPos(s) - last / 2) * FAN_SPACING * docs[0].offsetWidth -
      docs[0].offsetHeight * Math.sin((fanRot(s) * Math.PI) / 180);
    const fanDelay = (s: number) =>
      Math.max(0, FAN_START_ORDER.indexOf(fanPos(s))) * RISE_STAGGER;

    /* The cards' rise R: RISE_RATIO of the folder, capped at
       MAX_RISE, then cut back (bisection on the real rects, fan and all)
       only if the highest card would come within MIN_CLEARANCE of the
       top of the screen. Once per viewport size; put back before paint. */
    let rise = 0;
    let riseAt = "";
    const calibrate = () => {
      measureRest();
      const key = `${window.innerWidth}x${window.innerHeight}`;
      if (!docs.length) return;
      if (key === riseAt) {
        buildPoses();
        return;
      }
      const saved = docs.map((d) => [
        Number(gsap.getProperty(d, "x")),
        Number(gsap.getProperty(d, "y")),
        Number(gsap.getProperty(d, "rotation")),
      ]);
      const topAt = (R: number) => {
        gsap.set(docs, {
          x: fanX,
          y: (i: number) => restY[i] - R,
          rotation: fanRot,
        });
        return Math.min(...docs.map((d) => d.getBoundingClientRect().top));
      };
      const wanted = Math.min(RISE_RATIO * folder.getBoundingClientRect().height, MAX_RISE);
      if (topAt(wanted) >= MIN_CLEARANCE) rise = wanted;
      else {
        let lo = 0;
        let hi = wanted;
        for (let n = 0; n < 10; n++) {
          const mid = (lo + hi) / 2;
          if (topAt(mid) >= MIN_CLEARANCE) lo = mid;
          else hi = mid;
        }
        rise = lo;
      }
      gsap.set(docs, {
        x: (i: number) => saved[i][0],
        y: (i: number) => saved[i][1],
        rotation: (i: number) => saved[i][2],
      });
      riseAt = key;
      buildPoses();
    };

    /* The loop, as poses. P[s] is slot s's fan pose, rebuilt with the
       measurements (never read per frame). Loop position t in [0, N):
       t in [0,1) goes down through the pocket, front slot → back slot,
       deepest at t = 0.5; t in [1, N) runs forward through the slots.
       Every segment is a cubic Hermite whose tangents at each slot are
       shared with the next segment (Catmull-Rom through the slots, the
       pocket segment's ends included), so the path is one smooth curve. */
    type Pose = { x: number; y: number; r: number };
    let P: Pose[] = [];
    let sinkY = 0; // y and scale at the deepest point of the pocket
    let sinkS = 1;
    const fanY = (s: number) => restY[s] - rise;
    function buildPoses() {
      // Pocket: between the open front's top edge and the folder's bottom.
      const h = docs[0].offsetHeight;
      const fh = front.offsetHeight;
      const openDrop = fh * (REF_TOP_REST - topEdge(REF_REST_DEG + REF_SWING_DEG, REF_K));
      const floor = 4;
      sinkS = Math.min(1, (fh - openDrop - POCKET_GAP - floor) / h);
      // At restY[0] the card's bottom is h × (1 − REST_SLIVER) below the
      // closed front's top; move it to `floor` above the folder's bottom.
      sinkY = restY[0] + fh - floor - h * (1 - REST_SLIVER);
      P = docs.map((_, s) => ({ x: fanX(s), y: fanY(s), r: fanRot(s) }));
    }
    const herm = (a: number, b: number, m0: number, m1: number, f: number) => {
      const f2 = f * f;
      const f3 = f2 * f;
      return (
        (2 * f3 - 3 * f2 + 1) * a + (f3 - 2 * f2 + f) * m0 + (-2 * f3 + 3 * f2) * b + (f3 - f2) * m1
      );
    };
    // Velocity through slot s, per unit of loop travel (toward the front).
    const tan = (s: number, k: keyof Pose) =>
      s === 0
        ? P[0][k] - P[1][k]
        : s === last
          ? P[last - 1][k] - P[last][k]
          : (P[s - 1][k] - P[s + 1][k]) / 2;
    function pathAt(t: number) {
      t = mod(t, N);
      if (t < 1) {
        const f = t;
        const deep = Math.sin(Math.PI * f) ** 2; // 0 in the slots, 1 hidden
        const pick = (k: keyof Pose) => herm(P[0][k], P[last][k], tan(0, k), tan(last, k), f);
        return {
          x: pick("x"),
          y: pick("y") + (sinkY - (P[0].y + P[last].y) / 2) * deep,
          r: pick("r"),
          s: 1 - (1 - sinkS) * deep,
          near: (1 - 0.8 * f) * (1 - deep), // no lean while in the pocket
          z: f < 0.5 ? N + 1 : 0, // swap at the deepest point, hidden
          sh: SHADE[0] + (SHADE[last] - SHADE[0]) * f,
        };
      }
      const s = N - t; // (0, last]
      const s1 = Math.ceil(s - 1e-9); // the slot behind
      const s0 = s1 - 1; // the slot ahead
      const f = s1 - s; // 0 at s1 → 1 at s0
      const pick = (k: keyof Pose) => herm(P[s1][k], P[s0][k], tan(s1, k), tan(s0, k), f);
      return {
        x: pick("x"),
        y: pick("y"),
        r: pick("r"),
        s: 1,
        near: 1 - (0.8 * s) / last,
        z: Math.floor(t),
        sh: SHADE[s1] + (SHADE[s0] - SHADE[s1]) * f,
      };
    }
    const tOf = (i: number) => N - i + car.phase;
    const setX = docs.map((d) => gsap.quickSetter(d, "x", "px"));
    const setY = docs.map((d) => gsap.quickSetter(d, "y", "px"));
    const setR = docs.map((d) => gsap.quickSetter(d, "rotation", "deg"));
    // (quickSetter can't take the "scale" shorthand: one per axis.)
    const setSX = docs.map((d) => gsap.quickSetter(d, "scaleX"));
    const setSY = docs.map((d) => gsap.quickSetter(d, "scaleY"));
    const setSh = shades.map((d) => gsap.quickSetter(d, "opacity"));
    const setAX = arts.map((d) => gsap.quickSetter(d, "xPercent"));
    const setASX = arts.map((d) => gsap.quickSetter(d, "scaleX"));
    const setASY = arts.map((d) => gsap.quickSetter(d, "scaleY"));
    // Cursor over the folder, -1..1 from its centre: where it is, and the
    // smoothed value the fan follows. The box is read once per hover.
    const lean = { tx: 0, ty: 0, x: 0, y: 0 };
    let box: DOMRect | null = null;
    const onMove = (e: PointerEvent) => {
      if (!box) return;
      const n = (v: number) => Math.max(-1, Math.min(1, v));
      lean.tx = n(((e.clientX - box.left) / box.width) * 2 - 1);
      lean.ty = n(((e.clientY - box.top) / box.height) * 2 - 1);
    };
    const zNow = docs.map(() => -1);
    const setZ = (i: number, z: number) => {
      if (zNow[i] === z) return;
      zNow[i] = z;
      docs[i].style.zIndex = String(z);
    };
    const render = () => {
      docs.forEach((_, i) => {
        const p = pathAt(tOf(i));
        const life = car.speed;
        const by = p.near * life;
        setX[i](p.x + lean.x * LEAN_X * by);
        setY[i](p.y + lean.y * LEAN_Y * by);
        setR[i](p.r + lean.x * LEAN_DEG * by);
        // 0 → 1 over the two slots of travel that end in the pocket,
        // where it resets unseen (t = 0.5).
        const q = Math.max(0, (mod(tOf(i) - 0.5, N) - (N - 2)) / 2);
        setDrifting(i, q > 0);
        setAX[i]((1 - 2 * q) * DRIFT * life);
        const zoom = 1 + ZOOM * (1 - q) * life;
        setASX[i](zoom);
        setASY[i](zoom);
        setSX[i](p.s);
        setSY[i](p.s);
        setSh[i](p.sh);
        setZ(i, p.z);
      });
    };

    /* ONE ticker callback runs the carousel; added once, removed when the
       stack has settled, so hover in/out can never run two loops. Holds
       still off screen (AnimationGate's anim-idle) or in a hidden tab. */
    let ticking = false;
    const tick = (_t: number, dt: number) => {
      if (folder.closest(".anim-idle") || document.hidden) return;
      car.phase = mod(car.phase + (car.speed * dt * N) / (LOOP_S * 1000), N);
      const k = 1 - Math.exp(-dt / (LEAN_S * 1000));
      lean.x += (lean.tx - lean.x) * k;
      lean.y += (lean.ty - lean.y) * k;
      render();
    };
    const startTick = () => {
      if (ticking) return;
      ticking = true;
      gsap.ticker.add(tick);
    };
    const stopTick = () => {
      ticking = false;
      gsap.ticker.remove(tick);
    };
    const rampUp = (delay: number) => {
      gsap.to(car, {
        speed: 1,
        duration: RAMP_S * (1 - car.speed),
        ease: "sine.inOut",
        delay,
        onStart: () => {
          gsap.killTweensOf([...docs, ...shades, ...arts]);
          lean.x = lean.y = 0;
          startTick();
        },
      });
    };

    /* Every open/close starts from where things are, so quick in-out-in
       never leaves the folder half open. Reduced motion: the same fan,
       set instantly, and no carousel. */
    const open = () => {
      calibrate();
      closeTl?.kill();
      closeTl = null;
      gsap.killTweensOf(car);
      if (rm) {
        state.q = 1;
        applyFront();
        gsap.set(docs, {
          x: (i: number) => P[slotOf(i)].x,
          y: (i: number) => P[slotOf(i)].y,
          rotation: (i: number) => P[slotOf(i)].r,
        });
        return;
      }
      gsap.to(state, {
        q: 1,
        duration: OPEN_S,
        ease: springEase,
        onUpdate: applyFront,
        overwrite: true,
      });
      // Already turning (a click or press while open): carry on.
      if (ticking) {
        rampUp(0);
        return;
      }
      docs.forEach((doc, i) => {
        const p = pathAt(tOf(i));
        setZ(i, p.z);
        gsap.to(shades[i], { opacity: p.sh, duration: RISE_S, overwrite: true });
        gsap.to(doc, {
          x: p.x,
          y: p.y,
          rotation: p.r,
          scale: 1,
          duration: RISE_S,
          ease: RISE_EASE,
          delay: fanDelay(slotOf(i)),
          overwrite: true,
        });
      });
      rampUp(RISE_S + last * RISE_STAGGER);
    };
    const close = () => {
      gsap.killTweensOf(car);
      if (rm) {
        state.q = 0;
        applyFront();
        gsap.set(docs, { x: 0, rotation: 0, y: (i: number) => restY[slotOf(i)] });
        return;
      }
      stopTick();
      gsap.killTweensOf([state, ...docs, ...shades, ...arts]);
      closeTl?.kill();
      // Each card belongs to its nearest slot from here. Rounding can't
      // change the visible order: a card in the pocket rounds to the front
      // slot before its swap and to the back slot after it.
      car.speed = 0;
      car.phase = mod(Math.round(car.phase), N);
      docs.forEach((_, i) => setZ(i, pathAt(tOf(i)).z));
      arts.forEach((_, i) => setDrifting(i, false));
      closeTl = gsap.timeline({
        defaults: { ease: "power2.inOut" },
        // A resize while open is picked up once everything is back at rest.
        onComplete: () => {
          if (!over) measureRest();
        },
      });
      closeTl.to(
        docs,
        { x: 0, rotation: 0, scale: 1, y: (i: number) => restY[slotOf(i)], duration: DROP_S },
        0,
      );
      closeTl.to(arts, { xPercent: 0, scale: 1, duration: DROP_S }, 0);
      closeTl.to(shades, { opacity: (i: number) => SHADE[slotOf(i)], duration: DROP_S }, 0);
      closeTl.to(state, { q: 0, duration: SHUT_S, onUpdate: applyFront }, SHUT_AT);
    };

    const onResize = () => {
      if (!over && state.q === 0 && !closeTl?.isActive()) measureRest();
    };
    window.addEventListener("resize", onResize);

    const onEnter = (e: PointerEvent) => {
      over = true;
      box = folder.getBoundingClientRect();
      onMove(e);
      open();
    };
    const onLeave = () => {
      over = false;
      pressed = false;
      close();
    };
    const onDown = () => {
      if (rm) return;
      pressed = true;
      gsap.to(folder, { scale: 0.985, y: -2, ...PRESS, overwrite: "auto" });
    };
    const onUp = () => {
      if (!pressed) return;
      pressed = false;
      gsap.to(folder, { scale: 1, y: 0, ...PRESS, overwrite: "auto" });
      open();
    };
    if (fine) {
      folder.addEventListener("pointerenter", onEnter);
      folder.addEventListener("pointerleave", onLeave);
      if (!rm) folder.addEventListener("pointermove", onMove);
      folder.addEventListener("pointerdown", onDown);
      folder.addEventListener("pointerup", onUp);
    }

    // Clicking "My Work" used to navigate immediately via the plain
    // <Link>, cutting the spring-open animation off mid-flight if it was
    // still playing (click straight after the hover that started it) on
    // fine pointers, and not playing at all on touch — where this
    // handler used to not be attached, since the rest of this effect
    // never mounted there, so a tap fell straight through to the bare
    // <Link> with no animation and, on some mobile browsers, a first tap
    // consumed only as the hover-simulation Safari gives touch before a
    // second tap actually follows the link. Attached unconditionally now:
    // touch has no prior hover, so this runs the same open() itself.
    let navigateTimer = 0;
    let navigating = false;
    // The push lands where it always has: 270ms after the click (45% of
    // the old 600ms open), so the click behaviour is unchanged.
    const openDurationMs = 600;
    /* Navigation used to wait for the ENTIRE open animation — 600ms with
       six docs — before router.push even started, and only then did the
       route begin fetching. The animation is playing throughout, so the
       folder is not frozen, but the gap between the click and anything
       happening in the page is the whole animation plus the route load
       stacked end to end, which is what reads as a delayed response.
       Overlapped instead: the push fires just past the spring's own
       settle, while the docs are still easing into place, so the route
       loads UNDER the tail of the animation rather than after it. The
       ratio is deliberately not 0 — cutting straight to the push loses
       the open entirely, which is the bug this delay was added to fix. */
    const NAV_AT = 0.45;
    const onFolderClick = (e: MouseEvent) => {
      if (navigating) return;
      e.preventDefault();
      navigating = true;
      open();
      navigateTimer = window.setTimeout(
        () => {
          router.push("/work");
        },
        Math.round(openDurationMs * NAV_AT),
      );
    };
    /* And give the route a head start. Prefetching on the hover that
       precedes almost every click means the push above usually resolves
       from cache instead of starting a fetch — the half of the delay
       that is not animation. Idempotent in Next, so repeated hovers
       cost nothing. */
    const prefetchWork = () => router.prefetch("/work");
    folder.addEventListener("pointerenter", prefetchWork);
    folder.addEventListener("click", onFolderClick);

    return () => {
      if (fine) {
        folder.removeEventListener("pointerenter", onEnter);
        folder.removeEventListener("pointerleave", onLeave);
        folder.removeEventListener("pointermove", onMove);
        folder.removeEventListener("pointerdown", onDown);
        folder.removeEventListener("pointerup", onUp);
      }
      folder.removeEventListener("click", onFolderClick);
      folder.removeEventListener("pointerenter", prefetchWork);
      window.clearTimeout(navigateTimer);
      window.removeEventListener("resize", onResize);
      stopTick();
      stopTick();
      gsap.killTweensOf(car);
      closeTl?.kill();
      gsap.killTweensOf([state, folder, front, ...docs, ...shades, ...arts]);
      root.classList.remove("spring-on");
    };
  }, [afterIntro, router]);

  return (
    <section ref={rootRef} id="work" aria-label="Roles and projects">
      <div ref={pinRef} className="seq-pin relative min-h-svh overflow-hidden">
        {/* Stage 1 — pills */}
        <div className="pills-stage flex min-h-svh flex-col justify-start px-6 py-16 md:px-12 lg:px-20">
          <p
            className="pills-heading font-semibold leading-none tracking-[-0.03em] text-text-secondary"
            style={{ fontSize: "clamp(28px, 4vw, 56px)" }}
          >
            I am a...
          </p>
          <div className="pill-stack flex flex-col justify-start">
            {rows.map((set, ri) => (
              <div
                key={ri}
                className="pill-row flex w-max items-center"
              >
                {Array.from({ length: copies }, () => set)
                  .flat()
                  .map((label, i) => (
                  <span key={i} className="pill-slot inline-flex">
                    <button
                      type="button"
                      className="pill"
                      aria-label={label}
                      data-glow-base={
                        ALWAYS_GLOW.has(label) ? GLOW_BASE : undefined
                      }
                    >
                      <span className="pill-inner">
                        <span className="pill-face">{label}</span>
                      </span>
                      {/* Sibling of .pill-inner, not a child of it.
                          .pill-inner carries transform-style: preserve-3d,
                          which makes it a containing block for absolutely
                          positioned descendants — so from inside it the
                          definition centred on the label's box rather than
                          on the pill, and drifted the moment the pill
                          resized to fit the definition. */}
                      <span className="pill-face pill-face-back">
                        {DEFINITIONS[label] ?? label}
                      </span>
                    </button>
                  </span>
                ))}
              </div>
            ))}
          </div>
        </div>

        {/* Stage 2 — Projects folder */}
        <div className="projects-stage flex min-h-svh flex-col items-center justify-center px-6 md:px-12 lg:px-20">
          <h2
            aria-hidden
            className="work-bg-word pointer-events-none absolute left-0 top-1/2 z-0 w-full -translate-y-1/2 select-none whitespace-nowrap text-center font-semibold leading-none tracking-[-0.04em]"
            style={{ fontSize: "23vw" }}
          >
            Projects
          </h2>
          <span className="sr-only">Projects</span>

          <div className="relative z-10 flex flex-col items-center">
            {/* A split into .work-folder (filter) / .folder-spring
                (transform) was tried here to stop WebKit re-rasterising
                the drop-shadow every animated frame — it made the glow
                stop rendering on real Safari even at rest, for a reason
                not yet pinned down (isolation:isolate didn't fix it
                either), so it's reverted to this single-element version,
                the last confirmed-working state. The filter+transform-
                on-one-element cost this was addressing is real but
                untouched for now — revisit once there's an actual
                mechanism for the Safari bug, not another guess at one. */}
            {/* The whole folder — back, cards and front — is one link to
                the Projects page: one click target, one focus stop. The
                cards are decoration inside it, not links of their own. */}
            <Link
              href="/work"
              aria-label="View all projects"
              className="work-folder block outline-offset-8"
            >
                <span aria-hidden className="folder-back" />
                <span aria-hidden className="folder-docs">
                  {DOC_PROJECTS.map((p, i) => (
                    <span key={p.slug} className="folder-doc" data-i={i}>
                      <span className="folder-doc-inner">
                        {/* Only the top band of each sheet clears the folder
                            front, so the art is laid out larger than its
                            frame (see .folder-doc-art). Brushed Lips' source
                            is only 572px tall: less zoom keeps it sharp. */}
                        <span
                          className="folder-doc-art"
                          style={
                            p.slug === "brushed-lips"
                              ? ({ "--zoom": 1.15 } as React.CSSProperties)
                              : undefined
                          }
                        >
                        <Image
                          src={`/work/folder/${p.slug}.jpg`}
                          alt=""
                          fill
                          /* Eager, not the default lazy: these sheets sit
                             inside a pinned section a long way down the
                             page, so the default IntersectionObserver-based
                             lazy load only starts fetching/decoding them
                             once the reader has scrolled close — which is
                             also the exact moment the folder's own
                             scroll-scrubbed reveal is running, so the two
                             compete for the main thread on first approach.
                             Eager loading starts the fetch at mount instead,
                             well before that scroll happens, without going
                             as far as `priority` (which would also push
                             these into the initial preload set and compete
                             with the actual above-the-fold hero assets). */
                          loading="eager"
                          /* The art is ~650 CSS px wide; the hint asks for
                             a little more so retina gets the 1920px file. */
                          sizes="(max-width: 767px) 92vw, 950px"
                          quality={90}
                          className="object-cover"
                        />
                        </span>
                      </span>
                      <span className="folder-doc-shade" />
                    </span>
                  ))}
                </span>
                <span aria-hidden className="folder-front">
                  <span className="folder-label">My Work</span>
                </span>
            </Link>

            <p className="seq-caption mt-12 text-body-s text-text-muted">
              Curious? Click the folder.
            </p>
          </div>
        </div>

        {/* Final fade-to-black overlay */}
        <div className="seq-blackout pointer-events-none absolute inset-0 bg-bg" />
      </div>
    </section>
  );
}
