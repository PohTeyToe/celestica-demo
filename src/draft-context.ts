import { measures } from "./draft-grammar.ts";
import { words } from "./draft-words.ts";

const month = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const day = "(?:0?[1-9]|[12]\\d|3[01])(?:st|nd|rd|th)?";
export const calendarDate = new RegExp("\\b(?:(?:"+month+")\\.? +"+day+"|"+day+" +(?:"+month+")\\.?)(?:,? +\\d{4})?\\b","gi");
const nouns = words([...measures.keys()].sort((a,b)=>b.length-a.length).join("|")+"|margins?|income|profits?|loss(?:es)?|earnings","gi");

export const mentionsMeasure = (text:string) => text.search(nouns)>=0;

// A standalone identifier in a label (e.g. "Region 7") is context.
// A bare amount attached to a measure remains an editor row.
export function numberedLabel(text:string) {
  return /\p{L}/u.test(text) && !mentionsMeasure(text) && !/\b(?:was|were|is|at|of|to|from) +\d/i.test(text);
}
