import { PRODUCT_NAME } from "@/lib/product";
import type { Metadata } from "next";
import { Mona_Sans } from "next/font/google";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession, hasPermission } from "@/lib/auth/session";
import { Moment, type ScreenKey } from "@/components/marketing/moments";
import { Stage } from "@/components/marketing/stage";
import { Topbar } from "@/components/marketing/topbar";
import css from "@/components/marketing/landing.module.css";
import { SERENITY_PLOTS } from "@/lib/showcase/serenity-plots";

const font = Mona_Sans({ subsets: ["latin"], display: "swap", axes: ["wdth"] });

export const metadata: Metadata = {
  title: `${PRODUCT_NAME}: sales and marketing for villa developers`,
  description:
    "Publish your videos, answer WhatsApp, call your leads and track every villa buyer until they book, in one system.",
};

/** Where "Book a walkthrough" goes. Set it to a booking page to replace the email. */
const WALKTHROUGH =
  process.env.NEXT_PUBLIC_WALKTHROUGH_URL ||
  "mailto:sales@glentreehomes.in?subject=PROPREAL%20360%20walkthrough";

/**
 * The four parts people buy this for, in the order a buyer meets them. Each is
 * a name, one promise, one sentence and the screen itself. `at` is where the
 * villa behind the words has got to (see KEYS in scene.ts).
 */
const PARTS = [
  {
    id: "videos", at: 1, name: "Video pipeline",
    title: "Add one video. It goes out everywhere.",
    body: "Upload a villa walkthrough once. It gets your branding and captions, then goes to every channel you pick.",
  },
  {
    id: "whatsapp", at: 2, name: "WhatsApp",
    title: "Every message gets an answer, even at 11:47 pm",
    body: "Buyers get the price list, brochure and a visit time straight away. Your team can take over any chat.",
  },
  {
    id: "voice", at: 4, name: "Voice agent",
    title: "It calls your leads for you",
    body: "It works through your list inside the hours you set, asks what each buyer wants and writes it down.",
  },
  {
    id: "leads", at: 6, name: "Lead tracking",
    title: "Know who to call first",
    body: "Every enquiry is scored, given to a salesperson and followed from first message to booking.",
  },
] satisfies Array<{ id: ScreenKey; at: number; name: string; title: string; body: string }>;

const ALSO = [
  ["Site visits", "Booked, confirmed and on the calendar"],
  ["Follow-ups", "A date and a person for every buyer"],
  ["Ads", "Meta and Google spend, side by side"],
  ["Social calendar", "Plan, approve and schedule posts"],
  ["Loan cases", "Documents and bank status in one file"],
  ["Team access", "Each role opens only its own screens"],
] as const;

const FAQ = [
  {
    q: "What if it doesn’t know the answer?",
    a: "It says a colleague will confirm, and passes the chat to your team. Prices come only from the records you enter. It does not guess one.",
  },
  {
    q: "Will it call buyers late at night?",
    a: "No. You choose the calling hours and calls stay inside them. Messages can still be answered at any time.",
  },
  {
    q: "Can my salesperson take over a chat?",
    a: "Yes, at any point. They see the whole conversation, so the buyer doesn’t have to repeat anything.",
  },
  {
    q: "Who can see prices and payments?",
    a: "Only the roles you allow. If you close an area for a role, the page itself refuses to open.",
  },
];

/**
 * The public front page. Signed-in people go straight to work.
 *
 * Every figure here is read from this repository. There are no testimonials,
 * customer counts or response times, because nobody has supplied any. People and
 * numbers inside the screens are samples and say so.
 */
export default async function Home() {
  const session = await getSession();
  if (session) redirect(hasPermission(session, "analytics.view") ? "/dashboard" : "/ops");

  return (
    <main className={`${font.className} ${css.page}`}>
      <Topbar walkthrough={WALKTHROUGH} parts={PARTS.map(({ id, name }) => ({ id, name }))} />

      <Stage>
        <section className={css.hero} data-beat={0}>
          <h1>The sales and marketing system for villa developers</h1>
          <p>
            {PRODUCT_NAME} publishes your videos, answers WhatsApp, calls your leads and tracks every buyer
            until they book.
          </p>
          <div className={css.actions}>
            <a href={WALKTHROUGH} className={css.cta}>Book a walkthrough</a>
            <a href="#videos" className={css.quiet}>See what it does</a>
          </div>
        </section>

        {PARTS.map((s) => (
          <article key={s.id} className={css.beat} data-beat={s.at}>
            <div className={css.words} id={s.id}>
              <p className={css.part}>{s.name}</p>
              <h2>{s.title}</h2>
              <p>{s.body}</p>
              <Moment kind={s.id} />
            </div>
          </article>
        ))}

        <section className={css.aerial} data-beat={7}>
          <div>
            <h2>Already set up for a real project</h2>
            <p>
              Glentree Serenity in Nadergul, Hyderabad. All {SERENITY_PLOTS.length} villas are in the system,
              each one where it stands on the plan.
            </p>
          </div>
        </section>
      </Stage>

      <section className={`${css.wrap} ${css.desk}`} data-light>
        <h2>One screen to start the day</h2>
        <p>New leads, today’s visits and who needs a call, from every channel.</p>
        <figure>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/showcase/product-dashboard.webp" width={2040} height={1275} loading="lazy" className={css.byNight}
            alt="The dashboard: new leads, hot leads, site visits, bookings, and the follow-ups due today" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/showcase/product-dashboard-light.webp" width={2040} height={1275} loading="lazy" className={css.byDay}
            alt="The dashboard: new leads, hot leads, site visits, bookings, and the follow-ups due today" />
          <figcaption>The dashboard, with sample data</figcaption>
        </figure>
        <dl>
          {ALSO.map(([name, what]) => <div key={name}><dt>{name}</dt><dd>{what}</dd></div>)}
        </dl>
      </section>

      <section className={`${css.wrap} ${css.faq}`} data-light>
        <h2>What developers ask us first</h2>
        <div>
          {FAQ.map((f) => (
            <details key={f.q} name="faq"><summary>{f.q}</summary><p>{f.a}</p></details>
          ))}
        </div>
      </section>

      <section className={css.close} data-light>
        <div className={css.wrap}>
          <h2>See it with your own enquiries</h2>
          <p>Bring this week’s list. We’ll take you through it, one buyer at a time.</p>
          <a href={WALKTHROUGH} className={css.cta}>Book a walkthrough</a>
        </div>
        <footer className={css.wrap}>
          <span>{PRODUCT_NAME}</span>
          <Link href="/signin">Sign in</Link>
        </footer>
      </section>
    </main>
  );
}
