import { PRODUCT_NAME } from "@/lib/product";
import type { Metadata } from "next";
import { Schibsted_Grotesk } from "next/font/google";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getSession, hasPermission } from "@/lib/auth/session";
import { LiquidMark, Sky } from "@/components/marketing/sky";
import css from "@/components/marketing/landing.module.css";
import { SERENITY_PLOTS } from "@/lib/showcase/serenity-plots";

const font = Schibsted_Grotesk({ subsets: ["latin"], display: "swap" });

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
    when: "Thu, 11:47 pm",
    title: "She gets an answer, not a blue tick",
    body: "She asks about a 4 BHK. The price from your own list, the brochure and the location go back in the same chat.",
    screen: "WhatsApp",
    usual: "Someone sees it at ten the next morning. By then she has messaged two other builders.",
  },
  {
    when: "Thu, 11:48 pm",
    title: "Your team already knows who she is",
    body: "Her name, number and what she is looking for are saved from the conversation and given to a salesperson.",
    screen: "Leads",
    usual: "Her number stays on one person’s phone until they remember to pass it on.",
  },
  {
    when: "Fri, 10:05 am",
    title: "She gets the call she was promised",
    body: "The call list is worked in order, inside the hours you set. If she misses it, she is tried again later.",
    screen: "Voice calls",
    usual: "The list is long, so the first few names get called and the rest wait.",
  },
  {
    when: "Sat, 11:00 am",
    title: "Someone is at the gate to meet her",
    body: "The visit is on the calendar with a name against it, so she never has to explain herself twice.",
    screen: "Site visits",
    usual: "She drives out to the site and nobody there was told she was coming.",
  },
  {
    when: "The next weeks",
    title: "You don’t go quiet while she decides",
    body: "Families take time over a home. Each follow-up has a date and an owner until she says yes or no.",
    screen: "Follow-ups",
    usual: "Two polite messages, then silence. Nobody can say why she stopped replying.",
  },
  {
    when: "Until registration",
    title: "You both know what has been paid",
    body: "Her villa, the total, what has come in and what is left are in one record the whole way to registration.",
    screen: "Customers",
    usual: "Three spreadsheets, three balances and an awkward phone call.",
  },
];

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
      <header className={css.hero}>
        <Sky />
        <div className={css.wrap}>
          <nav className={css.nav} aria-label="Main">
            <span className={css.brand}><LiquidMark /> {PRODUCT_NAME}</span>
            <Link href="/signin" className={css.signin}>Sign in</Link>
          </nav>
          <div className={css.copy}>
            <h1>She messaged at 11:47 pm. Is she still yours in the morning?</h1>
            <p className={css.lead}>
              Villa buyers write when they’re finally home from work. {PRODUCT_NAME} answers them then, and
              stays with them through the visit, the booking and the registration.
            </p>
            <a href={WALKTHROUGH} className={css.cta}>Book a walkthrough</a>
          </div>
        </div>
        <div className={css.scene}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/showcase/serenity/hero-1.webp" width={1920} height={1446} fetchPriority="high"
            alt="A row of Glentree Serenity villas at dusk, lights on inside" />
          <figure className={css.chat}>
            <figcaption>Example conversation, 11:47 pm</figcaption>
            <p className={css.msg}>Hi, is a 4 BHK still available? Can we see it this weekend?</p>
            <p className={`${css.msg} ${css.reply}`}>
              Yes. I’ve sent the brochure and the location. Would Saturday at 11 suit you?
            </p>
          </figure>
        </div>
      </header>

      <section className={`${css.wrap} ${css.section}`}>
        <h2>Follow one buyer, from her first message to her keys</h2>
        <p className={css.intro}>
          Six moments where a sale usually slips away, what happens instead, and the screen your team
          opens for each one.
        </p>
        <ol className={css.journey}>
          {JOURNEY.map((s) => (
            <li key={s.screen} className={css.step}>
              <div className={css.when}>{s.when}</div>
              <div>
                <h3>{s.title}</h3>
                <p>{s.body}</p>
                <p className={css.where}>Your team opens {s.screen}</p>
              </div>
              <div className={css.usual}><b>What usually happens</b>{s.usual}</div>
            </li>
          ))}
        </ol>
      </section>

      <section className={css.control}>
        <div className={`${css.wrap} ${css.section}`}>
          <h2>It works for your team, on your terms</h2>
          <div className={css.trio}>
            <div>
              <h3>You set the hours</h3>
              <p>Calls go out between the times you choose. No buyer is phoned at dinner because a list was long.</p>
            </div>
            <div>
              <h3>A person can step in</h3>
              <p>Discounts and negotiation go to your people. Anyone on the team can pick up a chat midway.</p>
            </div>
            <div>
              <h3>Everyone sees their own part</h3>
              <p>The front desk doesn’t see payments. The site engineer doesn’t see the pipeline. You decide who opens what.</p>
            </div>
          </div>
        </div>
      </section>

      <section className={`${css.wrap} ${css.section} ${css.project}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/showcase/serenity/villa-elevation-300.webp" width={1600} height={1506} loading="lazy"
          alt="Front elevation of a 300 square yard triplex villa at Glentree Serenity" />
        <div>
          <h2>Built around a real project</h2>
          <p className={css.intro}>
            Glentree Serenity at Nadergul, Hyderabad. Its plots, sizes and dates are what the
            assistant answers from.
          </p>
          <dl className={css.facts}>
            <div><dt>Villas on the plan</dt><dd>{SERENITY_PLOTS.length}</dd></div>
            <div><dt>Main plot sizes</dt><dd>200, 267 and 300 sq yd</dd></div>
            <div><dt>Built-up area</dt><dd>2,800 to 4,286 sq ft</dd></div>
            <div><dt>Possession, as per RERA</dt><dd>October 2029</dd></div>
          </dl>
        </div>
      </section>

      <section className={`${css.wrap} ${css.section}`} style={{ paddingTop: 0 }}>
        <h2>What developers ask us first</h2>
        <div className={css.faq}>
          {FAQ.map((f) => (
            <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>
          ))}
        </div>
      </section>

      <section className={css.close}>
        <div className={`${css.wrap} ${css.section}`}>
          <h2>Bring this week’s enquiries. See what would have happened to them.</h2>
          <p>We’ll go through your own list together, one buyer at a time.</p>
          <a href={WALKTHROUGH} className={css.cta}>Book a walkthrough</a>
        </div>
      </section>
      <footer className={`${css.wrap} ${css.foot}`}>
        <span>{PRODUCT_NAME}</span>
        <Link href="/signin">Sign in</Link>
      </footer>
    </main>
  );
}
