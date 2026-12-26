/**
 * Turns what a network said into something a person can act on.
 *
 * Sentences written for people pass through untouched. Codes, credentials and
 * supplier names do not. Safe to run twice on the same text.
 */
const SETUP = "Posting from this dashboard needs to be set up again. Ask your administrator.";

const RULES: Array<[RegExp, (n: string, noun: string) => string]> = [
  // First, because sending again here could put the same thing out twice.
  [/may already be|returned no (id|tweet|localpost)|did not reach publish_complete/i, (n, noun) => `${n} may already have this ${noun}. Look at the account before trying again.`],
  [/invalid api.?key|connector is not configured|cannot publish through the publishing connector|gbp_account_id|linkedin_org_urn/i, () => SETUP],
  [/duplicate/i, (n, noun) => `${n} already has a ${noun} with the same text. Change it a little and try again.`],
  [/\b429\b|rate.?limit|too many (requests|calls)|request limit|quota ?exceeded|exceeded.*quota/i, (n) => `${n} is not taking more right now. Try again later.`],
  [/access.?token|oauth|invalid.?(token|credentials|grant)|token (has |is )?(expired|invalid)|session has (expired|been invalidated)|unauthori[sz]ed|authentication|\b401\b/i, (n) => `${n} needs to be connected again. Open Connections to do it.`],
  [/permission|forbidden|insufficient|\bscopes?\b|not authori[sz]ed|\b403\b/i, (n) => `${n} does not allow this for the connected account. Check the account's role, then connect it again.`],
  [/could not (read|be read|be prepared|fetch)|media (from|for upload)|storage/i, () => "The photo or video could not be read. Upload it again, then try again."],
  // The request may have arrived before the line dropped.
  [/could not be reached|fetch failed|timed? ?out|aborted|network|socket|econn|enotfound|http 5\d\d|\b50[0-4]\b|internal (server )?error|response was not json|unexpected error/i, (n, noun) => `${n} did not answer. Look at the account to see if the ${noun} is there before trying again.`],
];

/** Marks of a message meant for a developer. */
const TECHNICAL = /\bhttp\b|https?:|\bapi\b|json|graph|supabase|upload-?post|n8n|webhook|\btoken\b|\burn\b|etag|header|undefined|null|[a-z]+_[a-z]+|[{}<>[\]]|\(#\d+\)|\b[45]\d\d\b|[a-z][A-Z][a-z]+Exception|container error|unknown error|^error$/i;

/** Our own sentences that happen to contain a word the rules look for. */
const OURS = /needs to be connected again\.|^Posting from this dashboard|^Publishing is switched off|^Sending to .* was interrupted|may already be (live|there)\. (Look|Check)|before trying again\.$|^This missed its time|has reached its limit of|sign-in (for this account )?(has expired|could not be renewed)|public address\.$|^The photo or video could not be read|^The schedule could not be saved/;

export function plainError(raw: string | null | undefined, network = "The network", noun: "post" | "reply" | "account" | "call" | "update" = "post"): string {
  const text = (raw ?? "").trim();
  if (OURS.test(text)) return text;
  for (const [re, say] of RULES) if (re.test(text)) return say(network, noun);
  if (!text || TECHNICAL.test(text)) return `${network} did not accept this ${noun}. Check it and try again.`;
  return text;
}

/** The same idea for a screen that only reads: nothing was sent, so say nothing about sending. */
export function readError(raw: string | null | undefined, network: string): string {
  return /invalid|connector|token|\b40[13]\b|expired|not configured/i.test(raw ?? "")
    ? `${network} figures cannot be read right now. The connection needs to be checked: open Connections.`
    : `${network} did not answer. Try again in a few minutes.`;
}
