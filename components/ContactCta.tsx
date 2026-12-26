"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import RippleText from "@/components/RippleText";

/**
 * The Contact row: "Contact me" (mailto), the address, and Copy.
 *
 * Hover sequence anywhere in the area around Contact me and the address
 * (one shared state via the `contact-pair` wrapper; the address is NOT inside the
 * mailto link, but a click on it triggers that link): the existing ripple + arrow run and the address rises with
 * the arrow (same offset, delay, duration, easing); when the arrow's rise
 * ends the address runs one pulse of the site's cursor-ch-wave. One line
 * grows left to right from Contact me's left edge to the address's end. Copy keeps the LinkedIn/CV flip on hover and
 * turns "Copy" into "Copied" on click. Transform and opacity only.
 *
 * Touch / no hover: no wave, no extension. Reduced motion: no wave, no
 * letter transitions; text switches and rules appear without easing.
 */

const EMAIL = "hello@sinairhodes.com";
const EMAIL_CHARS = Array.from(EMAIL);

/* The address's wave starts on the arrow's own transitionend and steps
   26ms per letter, Contact me's own ripple step (RippleText STEP_MS). */
const WAVE_STEP_MS = 26;

/* One pulse of cursor-ch-wave (globals.css): lift 3.5px at 10% of its 3s
   cycle, settled by 26% — i.e. up at 300ms, down by 780ms, with the same
   easing on each segment. */
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const PULSE_MS = 780;
const PULSE: Keyframe[] = [
  { transform: "translateY(0)", easing: EASE },
  { transform: "translateY(-3.5px)", offset: 300 / PULSE_MS, easing: EASE },
  { transform: "translateY(0)" },
];

const COPIED_MS = 2000;

/* navigator.clipboard needs a secure context (and is missing on older
   iOS); the hidden-textarea + execCommand path covers the rest, with
   setSelectionRange because iOS Safari ignores select() alone. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.readOnly = true;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

/* "Cop" + a y/i cell + "ed". The y and i share one grid cell so they
   crossfade in place; "ed" is always laid out (space reserved, nothing
   moves when it appears) and is pulled left by the y/i width difference
   once the narrower i is showing. */
function CopyWord() {
  return (
    <span className="cw">
      <span className="cw-cop">Cop</span>
      <span className="cw-slot">
        <span className="cw-y">y</span>
        <span className="cw-i">i</span>
      </span>
      <span className="cw-ed">ed</span>
    </span>
  );
}

export default function ContactCta() {
  const rowRef = useRef<HTMLDivElement>(null);
  const pairRef = useRef<HTMLDivElement>(null);
  const ctaRef = useRef<HTMLAnchorElement>(null);
  const lineRef = useRef<HTMLSpanElement>(null);
  const emailRef = useRef<HTMLSpanElement>(null);
  const copyRef = useRef<HTMLButtonElement>(null);
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef(0);

  /* Geometry the transitions read: the line's full length (static width;
     only its scaleX animates), the arrow's rise copied onto the address,
     and the Copy word's widths. */
  useLayoutEffect(() => {
    const cta = ctaRef.current!;
    const line = lineRef.current!;
    const email = emailRef.current!;
    const copy = copyRef.current!;
    const row = rowRef.current!;
    const arrow = cta.querySelector<HTMLElement>(".ripple-arrow")!;
    const fit = () => {
      // Measured without any hover transform in play: rects of the
      // anchor and the address's own box (its lift sits on the parent).
      const a = cta.getBoundingClientRect();
      const e = email.getBoundingClientRect();
      const inline =
        Math.abs((e.top + e.bottom) / 2 - (a.top + a.bottom) / 2) < a.height / 2;
      // Under the address too only while it shares Contact me's line.
      line.style.width = `${inline ? e.right - a.left : a.width}px`;

      // The arrow rises -0.16em of its own font (.ripple-arrow hover).
      // Copy that offset and its transition so the address rises with it.
      const cs = getComputedStyle(arrow);
      row.style.setProperty("--cta-rise", `${-0.16 * parseFloat(cs.fontSize)}px`);
      row.style.setProperty("--cta-rise-duration", cs.transitionDuration);
      row.style.setProperty("--cta-rise-delay", cs.transitionDelay);
      row.style.setProperty("--cta-rise-ease", cs.transitionTimingFunction);

      const face = copy.querySelector<HTMLElement>(".flip-face")!;
      const w = (s: string) => face.querySelector<HTMLElement>(s)!.getBoundingClientRect().width;
      const cop = w(".cw-cop");
      const y = w(".cw-y");
      const i = w(".cw-i");
      const ed = w(".cw-ed");
      const full = copy.getBoundingClientRect().width;
      copy.style.setProperty("--cw-yi", `${y - i}px`);
      copy.style.setProperty("--cw-rest", String((cop + y) / full));
      copy.style.setProperty("--cw-copied", String((cop + i + ed) / full));
    };
    fit();
    document.fonts?.ready.then(fit);
    const ro = new ResizeObserver(fit);
    ro.observe(rowRef.current!);
    return () => ro.disconnect();
  }, []);

  /* The address wave. Started from the arrow's transitionend, so it runs
     the moment the arrow lands. Driven from JS so leaving mid-wave is
     clean: letters already lifting finish their pulse, letters not yet
     started never start. Re-entering never restarts a letter mid-pulse. */
  useEffect(() => {
    const pair = pairRef.current!;
    const arrow = ctaRef.current!.querySelector<HTMLElement>(".ripple-arrow")!;
    const hover = window.matchMedia("(hover: hover) and (pointer: fine)");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const chars = Array.from(emailRef.current!.querySelectorAll<HTMLElement>(".email-ch"));
    const anims: (Animation | null)[] = chars.map(() => null);
    let hovered = false;

    const wave = () => {
      if (!hovered || !hover.matches || reduced.matches) return;
      chars.forEach((el, i) => {
        let delay = i * WAVE_STEP_MS;
        const prev = anims[i];
        const t = prev?.effect?.getComputedTiming();
        if (t && t.progress != null) {
          delay = Math.max(delay, Number(t.endTime) - Number(t.localTime));
        } else {
          prev?.cancel();
        }
        anims[i] = el.animate(PULSE, { duration: PULSE_MS, delay });
      });
    };
    const onArrowEnd = (e: TransitionEvent) => {
      if (e.target === arrow && e.propertyName === "transform") wave();
    };
    const enter = () => {
      hovered = true;
      // Re-entered before the arrow's return had begun: it is still up,
      // nothing will transition, so no transitionend is coming.
      const raised = new DOMMatrixReadOnly(getComputedStyle(arrow).transform).m42 < 0;
      if (raised && arrow.getAnimations().length === 0) wave();
    };
    const leave = () => {
      hovered = false;
      anims.forEach((a, i) => {
        if (a && a.effect?.getComputedTiming().progress == null) {
          a.cancel();
          anims[i] = null;
        }
      });
    };
    // pointerover/out bubble through the display:contents wrapper; the
    // relatedTarget check ignores moves between its own children.
    const over = (e: PointerEvent) => {
      if (!pair.contains(e.relatedTarget as Node | null)) enter();
    };
    const out = (e: PointerEvent) => {
      if (!pair.contains(e.relatedTarget as Node | null)) leave();
    };
    arrow.addEventListener("transitionend", onArrowEnd);
    pair.addEventListener("pointerover", over);
    pair.addEventListener("pointerout", out);
    return () => {
      arrow.removeEventListener("transitionend", onArrowEnd);
      pair.removeEventListener("pointerover", over);
      pair.removeEventListener("pointerout", out);
      anims.forEach((a) => a?.cancel());
    };
  }, []);

  /* While any of the address is selected, show the overlay's own text and
     hide the glyph layer: Safari's selection highlight is translucent, so
     a lifted glyph underneath would otherwise show through it. */
  useEffect(() => {
    const onSel = () => {
      const el = emailRef.current;
      if (!el) return;
      const sel = getSelection();
      el.toggleAttribute(
        "data-selected",
        !!sel && !sel.isCollapsed && sel.containsNode(el, true),
      );
    };
    document.addEventListener("selectionchange", onSel);
    return () => document.removeEventListener("selectionchange", onSel);
  }, []);

  useEffect(() => () => clearTimeout(copyTimer.current), []);

  const onCopy = async () => {
    if (!(await copyText(EMAIL))) return;
    // Re-clicking only extends the hold: the transitions retarget from
    // wherever they are, so nothing stacks or restarts mid-letter.
    setCopied(true);
    clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
  };

  return (
    <div ref={rowRef} className="mt-14 flex flex-wrap items-center gap-x-8 gap-y-3">
      {/* `group` drives Contact me's existing ripple from either child;
          On desktop it is a fixed block with 32px (24px left) of padding,
          cancelled by equal margins, so the hover belongs to that area and
          not to the text: the address can rise without leaving the cursor
          behind. Below md, display:contents keeps the row's wrapping. The 3.5px nudges line the address's and
          Copy's glyphs up with the arrow's: centring the boxes leaves the
          arrow's ink ~3.5px lower than the text's (measured at desktop). */}
      <div ref={pairRef} className="contact-pair group contents md:-my-8 md:-ml-6 md:-mr-4 md:flex md:items-center md:gap-x-8 md:py-8 md:pl-6 md:pr-4">
        <a
          ref={ctaRef}
          href={`mailto:${EMAIL}`}
          className="relative inline-flex items-baseline text-body-l font-medium md:text-heading"
        >
          <RippleText arrow="right">Contact me</RippleText>
          <span aria-hidden ref={lineRef} className="contact-line" />
        </a>
        {/* -ml-8/pl-8 folds the row gap into the address's hit area, so
            moving from Contact me to the address never drops the hover.
            contact-email-lift carries the rise shared with the arrow.
            Clicking here opens the same mailto, so everything above the
            underline is one target; the vertical padding reaches the line
            even while raised. Not a second <a>: that would be a duplicate
            tab stop and stop the address being drag-selected. */}
        <span
          onClick={() => {
            if (getSelection()?.isCollapsed !== false) ctaRef.current?.click();
          }}
          className="contact-email-lift -ml-8 inline-block cursor-pointer pl-8 md:-my-4 md:py-4"
        >
          {/* Glyph spans carry the wave; a transparent plain-text copy on
              top carries selection, copying and screen readers (glyph
              spans each become their own unit in Safari's selection). No
              kerning on the overlay: inline-block glyphs can't kern
              either, so the two copies stay in register. */}
          <span
            ref={emailRef}
            className="contact-email relative inline-block text-body-m text-text-secondary md:translate-y-[3.5px] [&[data-selected]>.email-glyphs]:invisible [&[data-selected]>.select-text]:text-text-secondary"
          >
            <span aria-hidden className="email-glyphs inline-flex whitespace-pre">
              {EMAIL_CHARS.map((ch, i) => (
                <span key={i} className="email-ch inline-block">
                  {ch}
                </span>
              ))}
            </span>
            <span className="absolute inset-0 select-text whitespace-pre text-transparent [font-kerning:none] [font-variant-ligatures:none]">
              {EMAIL}
            </span>
          </span>
        </span>
      </div>

      {/* Outside the group: hover is the LinkedIn/CV flip (same classes),
          click runs Copy → Copied. */}
      <button
        ref={copyRef}
        type="button"
        onClick={onCopy}
        data-copied={copied ? "" : undefined}
        className="contact-copy flip-link has-rule relative -ml-4 inline-flex items-center py-3 text-overline uppercase tracking-[0.05em] text-text-muted md:translate-y-[3.5px]"
      >
        <span className="sr-only">Copy email address</span>
        <span className="flip-box" aria-hidden>
          <span className="flip-roll">
            <span className="flip-face">
              <CopyWord />
            </span>
            <span className="flip-face flip-face-alt">
              <CopyWord />
            </span>
          </span>
        </span>
        <span aria-hidden className="copy-rule-len">
          <span className="hover-rule" />
        </span>
      </button>
      <span aria-live="polite" className="sr-only">
        {copied ? "Email address copied" : ""}
      </span>
    </div>
  );
}
