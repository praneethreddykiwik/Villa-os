import type { CSSProperties } from "react";
import { CalendarCheck, Check, FileText, MapPin, Phone } from "lucide-react";
import css from "./landing.module.css";

/**
 * What the team sees at each moment. Drawn in the page rather than
 * photographed, so it stays sharp and can play as it is reached. The people
 * and amounts are made up, and every one of these says "Example".
 */
const n = (i: number) => ({ "--i": i }) as CSSProperties;

function Chat() {
  return (
    <>
      <p className={css.in} style={n(0)}>Hi, is a 4 BHK still available? Can we see it this weekend?</p>
      <p className={css.typing} aria-hidden><i /><i /><i /></p>
      <div className={css.out} style={n(4)}>
        <p>Yes. Here are the price list, the brochure and the location. Would Saturday at 11 suit you? We’ll call you in the morning to confirm.</p>
        <span className={css.file}><FileText size={16} aria-hidden /> Brochure</span>
        <span className={css.file}><MapPin size={16} aria-hidden /> Location</span>
      </div>
    </>
  );
}

function Lead() {
  const rows = [["Name", "Meera"], ["Looking for", "4 BHK villa"], ["Wants to visit", "This weekend"], ["Looked after by", "Arjun, Sales"]];
  return <dl className={css.lead}>{rows.map(([k, v], i) => <div key={k} style={n(i)}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
}

const WAVE = [22, 38, 60, 84, 52, 30, 68, 96, 74, 44, 26, 58, 88, 64, 36, 50, 78, 100, 70, 40, 24, 46, 72, 90, 56, 34, 62, 82, 48, 28, 54, 76, 42, 30, 20, 34];
function Call() {
  return (
    <>
      <p className={css.callHead}><span><Phone size={17} aria-hidden /></span> Calling Meera</p>
      <div className={css.wave} aria-hidden>{WAVE.map((h, i) => <i key={i} style={{ ...n(i), height: `${h}%` }} />)}</div>
      <p className={css.said} style={n(3)}>“Saturday works. My parents will come too.”</p>
      <p className={css.noted} style={n(5)}><Check size={16} aria-hidden /> Visit booked, three people coming</p>
    </>
  );
}

function Visit() {
  const days = [["Mon", 8], ["Tue", 9], ["Wed", 10], ["Thu", 11], ["Fri", 12], ["Sat", 13], ["Sun", 14]] as const;
  return (
    <>
      <ol className={css.week}>{days.map(([d, x]) => <li key={d} data-pick={d === "Sat" || undefined}><span>{d}</span><b>{x}</b></li>)}</ol>
      <p className={css.booked} style={n(3)}><CalendarCheck size={20} aria-hidden /><span><b>11:00 am, at the site gate</b>Arjun meets Meera and her parents</span></p>
    </>
  );
}

function FollowUps() {
  const items = [["Sunday", "Send the floor plan her father asked for"], ["Wednesday", "Call with the bank’s loan answer"], ["Next Saturday", "Second visit, with her sister. She says yes"]];
  return <ol className={css.tasks}>{items.map(([d, t], i) => <li key={d} style={n(i * 2)}><i><Check size={14} strokeWidth={3} aria-hidden /></i><span><b>{d}</b>{t}</span></li>)}</ol>;
}

function Ledger() {
  return (
    <>
      <p className={css.total}><span>Villa total</span><b>₹3.40 Cr</b></p>
      <div className={css.meter} aria-hidden><i /></div>
      <dl className={css.split}><div><dt>Received</dt><dd>₹3.40 Cr</dd></div><div><dt>Left to pay</dt><dd>Nothing</dd></div></dl>
    </>
  );
}

const SCREENS = { chat: Chat, lead: Lead, call: Call, visit: Visit, follow: FollowUps, ledger: Ledger };
export type ScreenKey = keyof typeof SCREENS;

export function Moment({ kind, screen }: { kind: ScreenKey; screen: string }) {
  const Screen = SCREENS[kind];
  return (
    <figure className={css.screen} data-reveal>
      <figcaption><b>{screen}</b><span>Example</span></figcaption>
      <Screen />
    </figure>
  );
}
