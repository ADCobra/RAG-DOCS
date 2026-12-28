"use client";

import { useEffect, useRef } from "react";

const [WIDTH, HEIGHT] = [1440, 400];
const RADIUS = 146;
const ZOOM = 3.3;
const LINE_HEIGHT = 17;
const DRIFT = 170; // how far the lens wanders from the middle; small enough for phones
const CURVE = "M-80 262 C 230 60, 470 70, 720 196 S 1220 340, 1520 120";

/** Real clauses of the sample contract. The middle line is the one that the lens reads out. */
const LINES = [
  "1.2 The Supplier may change or remove any feature of the Service at any time and without notice. 1.3 The Supplier will use reasonable efforts to keep the Service available. No level of availability is promised and no credit is given for periods when the Service cannot be used. 2.1 This agreement starts on 1 April 2026 and runs for an initial term of 36 months.",
  "3.1 The Customer will pay an annual fee of 84,000 pounds, invoiced in advance at the start of each contract year. 3.2 Invoices are due within 14 days of the invoice date. Late payments carry interest at 4 percent a month until paid. 3.4 Fees that have been paid are not refundable for any reason, including where the agreement ends early.",
  "2.2 At the end of the initial term the agreement renews automatically for further terms of 24 months each, unless the Customer gives written notice at least 180 days before the end of the current term. 3.3 The Supplier may increase the fees at any time by giving 30 days' notice. There is no limit on the amount of an increase.",
  "7.1 The Supplier's total liability under this agreement is limited to the fees paid by the Customer in the 3 months before the claim arose. 7.2 The Supplier is not liable for loss of profit, loss of data or any indirect loss. 7.3 Nothing in this agreement limits the liability of the Customer. 4.4 The Supplier will delete Customer Data within 30 days.",
  "9.1 During this agreement and for 24 months afterwards the Customer will not employ or engage anyone who works for the Supplier. 9.2 During this agreement the Customer will not buy or trial forecasting software from any other company. 10.1 The Supplier may end this agreement at any time by giving 30 days' written notice.",
];

/**
 * Fine print running along a curve, under a lens that makes it readable. The lens
 * wanders by itself and follows the pointer. It is only a picture, so screen
 * readers skip it.
 */
function FinePrintLens() {
  const svg = useRef<SVGSVGElement>(null);
  const curve = useRef<SVGPathElement>(null);
  const lens = useRef<SVGGElement>(null);
  const enlarged = useRef<SVGGElement>(null);

  useEffect(() => {
    // Kept here, because the refs are emptied before the last frame is cancelled.
    const [picture, path, glass, text] = [svg.current!, curve.current!, lens.current!, enlarged.current!];
    const length = path.getTotalLength();
    const moveTo = (x: number) => {
      // The curve never turns back, so halving finds the place that is above x.
      let [from, to] = [0, length];
      for (let i = 0; i < 12; i++) {
        const middle = (from + to) / 2;
        if (path.getPointAtLength(middle).x < x) from = middle;
        else to = middle;
      }
      const { y } = path.getPointAtLength(from);
      glass.setAttribute("transform", `translate(${x} ${y})`);
      text.setAttribute("transform", `scale(${ZOOM}) translate(${-x} ${-y})`);
    };

    let position = WIDTH / 2;
    let pointer: number | null = null;
    let frame = 0;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = (time: number) => {
      const goal = pointer ?? WIDTH / 2 + DRIFT * Math.sin(time / 6000);
      position += (goal - position) * 0.07;
      moveTo(position);
      frame = requestAnimationFrame(draw);
    };
    const follow = (event: PointerEvent) => {
      const matrix = picture.getScreenCTM();
      if (event.pointerType !== "mouse" || !matrix) return;
      pointer = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()).x;
      if (still) moveTo(pointer);
    };
    const leave = () => {
      pointer = null;
    };

    // Nothing moves while the picture is out of sight.
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      if (entry.isIntersecting && !still) frame = requestAnimationFrame(draw);
    });
    moveTo(position);
    observer.observe(picture);
    picture.addEventListener("pointermove", follow);
    picture.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      picture.removeEventListener("pointermove", follow);
      picture.removeEventListener("pointerleave", leave);
    };
  }, []);

  return (
    <svg
      ref={svg}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden
      className="block h-[clamp(15rem,28vw,30rem)] w-full select-none"
    >
      <defs>
        <path id="fine-curve" ref={curve} d={CURVE} />
        <clipPath id="fine-lens">
          <circle r={RADIUS} />
        </clipPath>
        <g id="fine-lines" className="fill-foreground font-serif" fontSize="13">
          {LINES.map((line, i) => (
            <text key={i} transform={`translate(0 ${(i - 2) * LINE_HEIGHT})`}>
              <textPath href="#fine-curve">{line}</textPath>
            </text>
          ))}
        </g>
      </defs>
      <use href="#fine-lines" opacity="0.6" />
      <g ref={lens} transform={`translate(${WIDTH / 2} 196)`}>
        <path
          d={`M${RADIUS * 0.74} ${RADIUS * 0.74} l74 74`}
          className="stroke-foreground"
          strokeWidth="22"
          strokeLinecap="round"
        />
        <circle r={RADIUS} className="fill-paper" />
        <g clipPath="url(#fine-lens)">
          <g ref={enlarged} transform={`scale(${ZOOM}) translate(${-WIDTH / 2} -196)`}>
            <use
              href="#fine-curve"
              transform="translate(0 -4)"
              fill="none"
              className="stroke-primary"
              strokeWidth="15"
            />
            <use href="#fine-lines" />
          </g>
        </g>
        <circle r={RADIUS} fill="none" className="stroke-foreground" strokeWidth="7" />
      </g>
    </svg>
  );
}

export default FinePrintLens;
