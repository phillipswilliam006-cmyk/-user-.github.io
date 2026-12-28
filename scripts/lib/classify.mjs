// Turns a rink's own session name ("Adult Stick & Puck", "Freestyle - Senior") into one of
// Rink Radar's four session types, or null when it isn't a public drop-in session.

export const TYPES = ["skate", "snp", "pickup", "freestyle"];

export const TYPE_NAMES = {
  skate: "Public Skate",
  snp: "Stick & Puck",
  pickup: "Pickup Hockey",
  freestyle: "Freestyle",
};

const SNP = /\b(stick\s*(?:&|and|n'?|-|\+)?\s*puck|stick\s*time|stick\s*(?:&|and|n'?)\s*shoot|sticks?\s*(?:&|and)\s*pucks?|puck\s*(?:&|and)\s*stick)\b/;
const PICKUP = /\b(pick[\s-]?up(?:\s+hockey)?|drop[\s-]?in\s+hockey|hockey\s+drop[\s-]?in|open\s+hockey|public\s+hockey|rat\s+hockey|shinny|adult\s+drop[\s-]?in|men'?s\s+drop[\s-]?in|women'?s\s+drop[\s-]?in|open\s+ice\s+hockey)\b/;
const FREESTYLE = /\b(free[\s-]?style|figure\s+skating\s+practice|figure\s+practice|patch\s+session|\bfs\b|practice\s+ice)\b/;
const EXCLUDE = /\b(learn[\s-]to[\s-](skate|play)|lessons?|class(es)?|camps?|clinic|league|try[\s-]?outs?|rentals?|private|party|parties|birthday|closed|cancel+ed|no\s+public|tournament|game\s+vs|showcase|evaluation|ltp|lts|members?\s+only|team\s+practice)\b/;
const SKATE_WORDS = /\b(public|open|family|adult|teen|cosmic|glow|themed|general|lunch|noon|toddler|parent|tot|senior|disco|rock|holiday|midnight)\b/;

export function classify(text) {
  if (!text) return null;
  const t = String(text).toLowerCase().replace(/\s+/g, " ").trim();
  if (/^public\s+(skate\s+)?shared\b/.test(t)) return "skate"; // "Public shared with Camp": public ice next to a camp
  if (EXCLUDE.test(t)) return null;
  if (SNP.test(t)) return "snp";
  if (PICKUP.test(t)) return "pickup";
  if (FREESTYLE.test(t)) return "freestyle";
  if (/\bskat/.test(t) && SKATE_WORDS.test(t)) return "skate";
  if (/\bpublic\s+(session|ice)\b/.test(t)) return "skate";
  if (/^(open|public)\s+skat/.test(t)) return "skate";
  return null;
}
