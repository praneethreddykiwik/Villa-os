/** "VERY_POSITIVE" as a person would write it: "Very positive". Keeps AI and SLA as they are said. */
export function sentence(code: string | null | undefined): string {
  if (!code) return "";
  const text = code.replace(/_/g, " ").toLowerCase().replace(/\b(ai|sla|emi|kyc|nri)\b/g, (w) => w.toUpperCase());
  return text.charAt(0).toUpperCase() + text.slice(1);
}
