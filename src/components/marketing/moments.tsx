import type { CSSProperties } from "react";
import { Check, FileText, MapPin, Phone, Play } from "lucide-react";
import css from "./landing.module.css";

/**
 * The four screens on the front page. Drawn in the page rather than
 * photographed, so they stay sharp and can play as they are reached. The people
 * and scores are made up, and every one of these says "Example".
 */
const n = (i: number) => ({ "--i": i }) as CSSProperties;

function Videos() {
  const steps = ["Uploaded", "Branding added", "Captions written", "Posted"];
  return (
    <>
      <div className={css.clip}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/showcase/serenity/hero-1.webp" alt="" loading="lazy" />
        <Play size={20} fill="currentColor" aria-hidden />
        <b>Walkthrough, 4 BHK villa</b>
      </div>
      <ol className={css.steps}>{steps.map((t, i) => <li key={t} style={n(i)}><i><Check size={13} strokeWidth={3} aria-hidden /></i>{t}</li>)}</ol>
      <p className={css.where} style={n(5)}>{["Instagram", "YouTube", "Facebook", "X"].map((c) => <span key={c}>{c}</span>)}</p>
    </>
  );
}

function Chat() {
  return (
    <>
      <p className={css.in} style={n(0)}>Hi, is a 4 BHK still available? Can we see it this weekend?</p>
      <p className={css.typing} aria-hidden><i /><i /><i /></p>
      <div className={css.out} style={n(4)}>
        <p>Yes. Here are the price list, the brochure and the location. Would Saturday at 11 suit you?</p>
        <span className={css.file}><FileText size={16} aria-hidden /> Brochure</span>
        <span className={css.file}><MapPin size={16} aria-hidden /> Location</span>
      </div>
    </>
  );
}

const WAVE = [22, 38, 60, 84, 52, 30, 68, 96, 74, 44, 26, 58, 88, 64, 36, 50, 78, 100, 70, 40, 24, 46, 72, 90, 56, 34, 62, 82, 48, 28, 54, 76, 42, 30, 20, 34];
function Call() {
  return (
    <>
      <p className={css.callHead}><span><Phone size={17} aria-hidden /></span> Calling Meera</p>
      <div className={css.wave} aria-hidden>{WAVE.map((h, i) => <i key={i} style={{ ...n(i), height: `${h}%` }} />)}</div>
      <p className={css.said} style={n(3)}>“Saturday works. My parents will come too.”</p>
      <p className={css.noted} style={n(5)}><Check size={16} aria-hidden /> Noted: 4 BHK, visit on Saturday</p>
    </>
  );
}

function Leads() {
  const rows = [["Meera", "Visit on Saturday", 86, "Hot"], ["Rohan", "Asked for a floor plan", 69, "Warm"], ["Vikram", "First message today", 41, "New"]] as const;
  return (
    <ol className={css.leads}>
      {rows.map(([who, what, score, heat], i) => (
        <li key={who} style={n(i)}>
          <span><b>{who}</b>{what}</span>
          <span data-heat={heat}>{heat}</span>
          <b aria-label={`Score ${score} out of 100`}>{score}</b>
        </li>
      ))}
    </ol>
  );
}

const SCREENS = { videos: Videos, whatsapp: Chat, voice: Call, leads: Leads };
export type ScreenKey = keyof typeof SCREENS;
const TITLES: Record<ScreenKey, string> = { videos: "Publish a video", whatsapp: "WhatsApp", voice: "Voice calls", leads: "Leads" };

export function Moment({ kind }: { kind: ScreenKey }) {
  const Screen = SCREENS[kind];
  return (
    <figure className={css.screen} data-reveal>
      <figcaption><b>{TITLES[kind]}</b><span>Example</span></figcaption>
      <Screen />
    </figure>
  );
}
