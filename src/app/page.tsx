import { PRODUCT_NAME } from "@/lib/product";
import type { Metadata } from "next";
import { Mona_Sans } from "next/font/google";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession, hasPermission } from "@/lib/auth/session";
import { Moment, type ScreenKey } from "@/components/marketing/moments";
import { Stage } from "@/components/marketing/stage";
import { HoursDial, RolePicker, TakeOver } from "@/components/marketing/terms";
import { Topbar } from "@/components/marketing/topbar";
import css from "@/components/marketing/landing.module.css";
import { SERENITY_PLOTS } from "@/lib/showcase/serenity-plots";

const font = Mona_Sans({ subsets: ["latin"], display: "swap", axes: ["wdth"] });

export const metadata: Metadata = {
  title: `${PRODUCT_NAME}: keep every villa buyer who reaches out`,
  description:
    "For villa developers. Buyers get an answer the moment they message, a call back, a site visit and a clear record through to registration.",
};

/** Where "Book a walkthrough" goes. Set it to a booking page to replace the email. */
const WALKTHROUGH =
  process.env.NEXT_PUBLIC_WALKTHROUGH_URL ||
  "mailto:sales@glentreehomes.in?subject=PROPREAL%20360%20walkthrough";

/**
 * One buyer, in order. This is also the map of the product: each step names
 * the screen it lives on, so a reader sees what the pages are for and how one
 * hands over to the next without being shown a feature list.
 */
const JOURNEY = [
  {
    day: "Thursday",
    time: "11:47 pm",
    kind: "chat",
    title: "She gets an answer, not a blue tick",
    body: "Meera asks about a 4 BHK. The price list, the brochure and the location go back in the same chat, with a time to visit and a promise to call in the morning.",
    screen: "WhatsApp",
    usual: "Someone sees her message at ten the next morning. By then she has written to two other builders.",
  },
  {
    day: "Thursday",
    time: "11:48 pm",
    kind: "lead",
    title: "Your team already knows who she is",
    body: "Her name, her number and what she wants are saved from the chat and given to Arjun in sales. He sees them when he starts work.",
    screen: "Leads",
    usual: "Her number sits on one person’s phone until they remember to pass it on.",
  },
  {
    day: "Friday",
    time: "10:05 am",
    kind: "call",
    title: "She gets the call she was promised",
    body: "Calls start at the hour you set, and she is on the list. She says Saturday suits her. If she had missed the call, she would be tried again later.",
    screen: "Voice calls",
    usual: "The list is long, so the first few names get called. Hers is not one of them.",
  },
  {
    day: "Saturday",
    time: "11:00 am",
    kind: "visit",
    title: "Arjun is at the gate to meet her",
    body: "The visit is on his calendar, and he has read her chat. He knows she wants a 4 BHK and that her parents are coming, so she doesn’t have to explain it again.",
    screen: "Site visits",
    usual: "She drives out to the site and nobody there was told she was coming.",
  },
  {
    day: "The weeks after",
    time: "Until she’s sure",
    kind: "follow",
    title: "You don’t go quiet while she decides",
    body: "Her father wants the floor plan. The bank needs an answer. Her sister hasn’t seen it yet. Each one gets a date and a person to do it, and then she says yes.",
    screen: "Follow-ups",
    usual: "She gets two polite messages, then nothing. She buys somewhere else and nobody can say why.",
  },
  {
    day: "In the end",
    time: "Registration",
    kind: "ledger",
    title: "The villa is hers, and the numbers agree",
    body: "From her booking onwards, her villa, the total and every payment have been in one record. On registration day there is nothing left to argue about.",
    screen: "Customers",
    usual: "Three spreadsheets, three different balances and an awkward phone call.",
  },
] satisfies Array<{ day: string; time: string; kind: ScreenKey; title: string; body: string; screen: string; usual: string }>;

const FAQ = [
  {
    q: "What if it doesn’t know the answer?",
    a: "It says a colleague will confirm, and passes the conversation to your team. Prices and dates come only from the records you enter. If a price is missing, it does not guess one.",
  },
  {
    q: "Will it call buyers late at night?",
    a: "No. You choose the calling hours and calls stay inside them. Messages can still be answered at any time.",
  },
  {
    q: "Can my salesperson take over a chat?",
    a: "Yes, at any point. They read the whole conversation first, so the buyer doesn’t have to repeat anything.",
  },
  {
    q: "Who can see prices and payments?",
    a: "Only the roles you allow. When you switch an area off for a role, it leaves their menu and the page itself refuses to open.",
  },
];

/**
 * The public front page. Signed-in people go straight to work.
 *
 * Every figure here is read from this repository. There are no testimonials,
 * customer counts or response times, because nobody has supplied any.
 */
export default async function Home() {
  const session = await getSession();
  if (session) redirect(hasPermission(session, "analytics.view") ? "/dashboard" : "/ops");

  return (
    <main className={`${font.className} ${css.page}`}>
      <Topbar walkthrough={WALKTHROUGH} />

      <Stage>
        <section className={css.hero} data-beat={0}>
          <h1>Meera messaged at 11:47&nbsp;pm. Is she still yours in the morning?</h1>
          <p>
            She has just got home from work and wants to see a villa this weekend. Your office opens at ten.{" "}
            {PRODUCT_NAME} answers her now, and stays with her until the villa is hers.
          </p>
          <a href={WALKTHROUGH} className={css.cta}>Book a walkthrough</a>
          <figure className={css.unread}>
            <figcaption>Meera, 11:47 pm, not answered yet</figcaption>
            <p>Hi, is a 4 BHK still available? Can we see it this weekend?</p>
          </figure>
        </section>

        <h2 className={css.sr}>Follow Meera from her first message to the day the villa is hers</h2>
        {JOURNEY.map((s, i) => (
          <article key={s.kind} className={css.beat} data-beat={i + 1}>
            <div className={css.words}>
              <p className={css.time}><span>{s.day}</span>{s.time}</p>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
              <Moment kind={s.kind} screen={s.screen} />
              <p className={css.usual}><b>What usually happens</b>{s.usual}</p>
            </div>
          </article>
        ))}

        <section className={css.aerial} data-beat={JOURNEY.length + 1}>
          <div>
            <h2>That was Meera’s villa. Here are the other {SERENITY_PLOTS.length - 1}.</h2>
            <p>
              Each one stands where it does on the plan of Glentree Serenity, and each one starts with
              somebody’s message.
            </p>
          </div>
        </section>
      </Stage>

      <section className={css.project} data-light>
        <div className={css.photo}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/showcase/serenity/hero-1.webp" width={1920} height={1446} loading="lazy"
            alt="A row of Glentree Serenity villas at dusk, lights on inside" />
        </div>
        <div className={`${css.wrap} ${css.facts}`}>
          <h2>Built around a real project</h2>
          <p>Glentree Serenity at Nadergul, Hyderabad. Its plots, sizes and dates are what the assistant answers from.</p>
          <dl>
            <div><dt>Villas on the plan</dt><dd>{SERENITY_PLOTS.length}</dd></div>
            <div><dt>Main plot sizes</dt><dd>200, 267 and 300 sq yd</dd></div>
            <div><dt>Built-up area</dt><dd>2,800 to 4,286 sq ft</dd></div>
            <div><dt>Possession, as per RERA</dt><dd>October 2029</dd></div>
          </dl>
        </div>
      </section>

      <section className={css.terms} data-light>
        <div className={css.wrap}>
          <h2>It works for your team, on your terms</h2>
          <div className={css.hours}>
            <div>
              <h3>You set the hours</h3>
              <p>Messages are answered day and night. Calls go out only between the times you choose. Drag the ring to try a different hour.</p>
            </div>
            <HoursDial />
          </div>
          <div className={css.pair}>
            <div>
              <h3>Everyone sees their own part</h3>
              <p>Pick a role to see what opens for them. A closed screen leaves their menu, and the page itself refuses to open.</p>
              <RolePicker />
            </div>
            <div>
              <h3>A person can step in</h3>
              <p>Discounts and negotiation go to your people. Anyone on the team can pick up a chat midway.</p>
              <TakeOver />
            </div>
          </div>
        </div>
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
          <h2>Tonight, someone like Meera will message you.</h2>
          <p>She can still be yours in the morning. Bring this week’s enquiries, and we’ll go through them together, one buyer at a time, to see where each of them would be now.</p>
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
