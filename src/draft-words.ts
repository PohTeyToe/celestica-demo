import nlp from "compromise/two";

// JavaScript's \b splits names at accented letters, including the first
// letter. Keep Unicode letters, combining marks and numbers in one word.
export function words(pattern:string,flags="i") {
  return new RegExp("(?<![\\p{L}\\p{M}\\p{N}_])(?:"+pattern+")(?![\\p{L}\\p{M}\\p{N}_])",flags+"u");
}
export const escape = (s:string)=>s.replace(/[.*+?^$()|[\]{}\\]/g,"\\$&");
export const named = (names:string[],flags="i")=>words([...names].sort((a,b)=>b.length-a.length).map(escape).join("|"),flags);
export const documentName = words("10-[kq]|8-k|20-f|40-f|sec|edgar|xbrl","gi");
export const capitals = words("\\p{Lu}[\\p{L}\\p{M}\\p{N}-]*","g");
export const title = /^(?:mr|mrs|ms|mx|dr|prof|professor|sir|madam)\.?$/i;

// These tags classify only figureless text. They never supply or change
// a company, amount, measure, date or sign in the financial grammar.
export function personName(text:string) {
  const parts=text.split(/\s+/);
  if (!parts.every(w=>/^[\p{Lu}\p{Lt}\p{Lo}][\p{L}\p{M}’'.-]*$/u.test(w))) return false;
  return parts.length>1 && title.test(parts[0]) || nlp(text).has("^#Person+$");
}
export function clause(text:string) {
  return nlp(text).has("#Verb");
}
export function startsWithVerb(text:string) {
  const parsed=nlp(text);
  return parsed.has("^#Verb") && !parsed.has("^#Verb #Verb");
}
