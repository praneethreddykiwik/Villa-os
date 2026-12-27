import { mutate, read } from "../db";
import { db as supabase } from "../osf/supabase";

/**
 * "STOP MEANS STOP", IN ONE PLACE.
 *
 * The app keeps people in two stores: the operations customers and the sales
 * leads. Each had its own opt-out, so somebody who told one side to stop was
 * still messaged by the other and still rung by the phone agent.
 */

const ONLY_STOP = /^\W*(please\s+)?(stop|unsubscribe|opt[\s-]?out|cancel|end|quit)(\s+(it|this|all|now|please|messages?|messaging|texting|calling))*\W*$/i;
const ASKS_TO_STOP =
  /\b(unsubscribe|opt\s?-?me\s?-?out|opt[\s-]?out|leave me alone|remove me|remove my number)\b|\b(do\s?not|do\s?n['’]?o?t|never|stop)\s+(ever\s+)?(contact|message|messaging|msg|text|texting|call|calling|disturb|bother|sending)(ing)?\s+(me|us|to me|messages?|this number)\b/i;

/**
 * Certain enough to act on without asking anybody. Narrow on purpose: "is there
 * a bus stop nearby?" is a question from a buyer. The assistant still handles
 * the softer ways of saying it.
 */
export function isOptOut(text: string): boolean {
  return ONLY_STOP.test(text) || ASKS_TO_STOP.test(text);
}

const key = (phone: string) => phone.replace(/\D/g, "").slice(-10);
const configured = () => Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

/** The operations store alone. Instant, for checks that cannot wait. */
export function optedOutHere(phone: string): boolean {
  const k = key(phone);
  return k.length === 10 && read().customers.some((c) => c.optedOut && key(c.phone) === k);
}

/** Either store. Throws when the lead store cannot answer: not knowing is not a yes. */
export async function hasOptedOut(phone: string): Promise<boolean> {
  if (optedOutHere(phone)) return true;
  const k = key(phone);
  if (!configured() || k.length !== 10) return false;
  const { data, error } = await supabase()
    .from("villa_leads").select("id").eq("opted_out", true).like("phone", `%${k}`).limit(1);
  if (error) throw new Error(`opt-out check failed: ${error.message}`);
  return (data ?? []).length > 0;
}

/** Record it on both sides. The store that heard it has already saved its own copy. */
export async function shareOptOut(phone: string | null | undefined): Promise<void> {
  const k = key(phone ?? "");
  if (k.length !== 10) return;
  if (read().customers.some((c) => !c.optedOut && key(c.phone) === k)) {
    mutate((d) => {
      for (const c of d.customers) if (key(c.phone) === k) c.optedOut = true;
    });
  }
  if (!configured()) return;
  const { error } = await supabase()
    .from("villa_leads")
    .update({ opted_out: true, opted_out_at: new Date().toISOString(), consent_status: "opted_out" })
    .eq("opted_out", false).like("phone", `%${k}`);
  if (error) console.error("[opt-out] could not be copied to the lead store:", error.message);
}
