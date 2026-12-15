import index from "../data/filing-scopes.json" with {type:"json"};

// The saved editor and both API routes share the index for those exact
// accessions. New filings use the same extractor when read from EDGAR.
export const savedScopes: Record<string,string[]> = index;

// These are names of parts of a company, never extra financial cells.
// Read the dimensions before htmlToText discards the inline XBRL header.
// A filing can also name businesses in a list without tagging them.
export function filingScopes(html:string, text:string) {
  const names = new Set<string>();
  const add = (name:string) => {
    const clean = name.trim().replace(/\s+/g," ");
    if (clean && !/^(?:other|total|reportable|consolidated|corporate|eliminations)$/i.test(clean)) names.add(clean);
  };
  for (const [,member] of html.matchAll(/<xbrldi:explicitMember\b[^>]*\bdimension=["'][\w-]+:(?:StatementBusinessSegments|Subsegments|ProductOrService)Axis["'][^>]*>\s*[\w-]+:(\w+)Member\s*</gi)) {
    const label = member.replace(/(?:Reportable)?(?:Segment|ProductGroup)$/,"")
      .replace(/([a-z])and(?=[A-Z])/g,"$1 And").replace(/([a-z])(\d+)/g,"$1 $2")
      .replace(/([A-Z]+)([A-Z][a-z])/g,"$1 $2").replace(/([a-z])([A-Z])/g,"$1 $2");
    add(label);
  }
  // Expand tagged acronyms from the filing and keep named subsegments.
  const prose = text.replace(/\s+/g," ");
  for (const label of [...names]) {
    const [prefix,...rest] = label.split(" ");
    if (!/^[A-Z]{2,}$/.test(prefix)) continue;
    if (rest.length && names.has(prefix)) add(rest.join(" "));
    if (rest.length) continue;
    const expansion = prose.match(new RegExp("\\b((?:[A-Z][a-z]+ (?:and )?){1,5}[A-Z][a-z]+) \\("+prefix+"\\)"));
    if (expansion) add(expansion[1]);
  }
  // Only a named list attached to a business noun, never a generic
  // capitalised word encountered elsewhere in the annual report.
  for (const [,list] of prose.matchAll(/\b(?:comprised of|consists? of|includes?) ([\w& ,()-]{1,200}?) (?:businesses|end markets|reporting units)\b/g)) {
    const group = list.split(/\b(?:our|the|of) /).at(-1)!;
    for (const phrase of group.replace(/ \([^)]+\)/g,"").split(/, (?:and )?| and /)) {
      if (/^[A-Z][\w-]*(?: [A-Z][\w-]*){0,4}$/.test(phrase)) add(phrase);
    }
  }
  return [...names].sort();
}
