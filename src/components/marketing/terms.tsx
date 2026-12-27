"use client";

import { useRef, useState } from "react";
import { Check, Lock } from "lucide-react";
import css from "./landing.module.css";

const OPEN = 10 * 60, CLOSE = 19 * 60, DAY = 1440, R = 150;
const clockText = (m: number) => { const h = Math.floor(m / 60); return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")}\u00a0${h < 12 ? "am" : "pm"}`; };
const point = (m: number, r: number) => { const a = (m / DAY) * Math.PI * 2 - Math.PI / 2; return [200 + Math.cos(a) * r, 200 + Math.sin(a) * r].map((v) => v.toFixed(2)) as [string, string]; };

/** A whole day as a ring. Drag it, or use the arrow keys, and see what a buyer gets at that hour. */
export function HoursDial() {
  const [at, setAt] = useState(23 * 60 + 45);
  const svg = useRef<SVGSVGElement>(null);
  const calling = at >= OPEN && at < CLOSE;
  const [x, y] = point(at, R), [ox, oy] = point(OPEN, R), [cx, cy] = point(CLOSE, R);

  const drag = (e: React.PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    const a = Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) + Math.PI / 2;
    setAt((Math.round((((a / (Math.PI * 2)) * DAY + DAY) % DAY) / 15) * 15) % DAY);
  };

  return (
    <div className={css.dial}>
      <svg ref={svg} viewBox="0 0 400 400" aria-hidden data-day={calling || undefined}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); drag(e); }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e); }}>
        {Array.from({ length: 96 }, (_, i) => {
          const m = i * 15, major = i % 4 === 0, [a, b] = point(m, 176), [c, d] = point(m, major ? 188 : 182);
          return <line key={i} x1={a} y1={b} x2={c} y2={d} className={css.tick} data-open={(m >= OPEN && m <= CLOSE) || undefined} />;
        })}
        <circle cx="200" cy="200" r={R} className={css.track} />
        <path d={`M${ox} ${oy}A${R} ${R} 0 0 1 ${cx} ${cy}`} className={css.open} />
        <circle cx={x} cy={y} r="17" className={css.knob} />
      </svg>
      <div className={css.read}>
        <label htmlFor="buyer-time">A buyer writes at</label>
        <output htmlFor="buyer-time">{clockText(at)}</output>
        <input id="buyer-time" type="range" min={0} max={DAY - 15} step={15} value={at} aria-valuetext={clockText(at)} onChange={(e) => setAt(Number(e.target.value))} />
      </div>
      <dl className={css.answer} aria-live="polite">
        <div><dt>Her message</dt><dd>Answered straight away</dd></div>
        <div><dt>Her call</dt><dd>{calling ? "Can go out now" : `Waits until ${clockText(OPEN)}`}</dd></div>
      </dl>
    </div>
  );
}

/** Taken from the access each role is really given. */
const SCREENS = ["Buyer chats", "Voice calls", "Leads", "Follow-ups", "Loan status", "Posts", "Business numbers", "Settings"] as const;
const ROLES: Array<{ name: string; open: string }> = [
  { name: "Front desk", open: "11000000" }, { name: "Sales", open: "11111100" }, { name: "Loan desk", open: "11111000" },
  { name: "Marketing", open: "11000100" }, { name: "Owner", open: "11111111" },
];

export function RolePicker() {
  const [who, setWho] = useState(0);
  const role = ROLES[who]!;
  return (
    <div className={css.roles}>
      <div role="group" aria-label="Choose a role">
        {ROLES.map((r, i) => <button key={r.name} type="button" aria-pressed={i === who} onClick={() => setWho(i)}>{r.name}</button>)}
      </div>
      <ul aria-live="polite">
        {SCREENS.map((s, i) => {
          const on = role.open[i] === "1";
          return <li key={s} data-off={!on || undefined}>{on ? <Check size={17} aria-hidden /> : <Lock size={15} aria-hidden />}{s}<span className={css.sr}>{on ? ", can open" : ", closed"}</span></li>;
        })}
      </ul>
    </div>
  );
}

export function TakeOver() {
  const [mine, setMine] = useState(false);
  return (
    <div className={css.take} data-mine={mine || undefined}>
      <p className={css.in}>Can you do anything on the price?</p>
      <p className={css.out}>{mine ? "Hi Meera, Arjun here. Let me talk to my manager and call you at four." : "I’ll ask a colleague to talk to you about that. They’ll reply here."}</p>
      <div>
        <span aria-live="polite">{mine ? "Arjun is replying" : "The assistant is replying"}</span>
        <button type="button" onClick={() => setMine(!mine)}>{mine ? "Hand it back" : "Take over this chat"}</button>
      </div>
    </div>
  );
}
