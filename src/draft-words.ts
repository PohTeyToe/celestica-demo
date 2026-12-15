export type Note = {text: string; offset: number};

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
