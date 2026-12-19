export type Rule = { rule_id: string; severity: "ERROR" | "WARN"; message: string };

const rules: Rule[] = [
  {"rule_id": "banned-word", "severity": "ERROR", "message": "Check whether a more specific word or claim would help. Keep precise uses."},
  {"rule_id": "generic-structural", "severity": "ERROR", "message": "Check what 'structural' describes. Keep it when it names a real property or established term."},
  {"rule_id": "banned-filler", "severity": "ERROR", "message": "Check whether this phrase adds meaning."},
  {"rule_id": "repeated-in-practice", "severity": "ERROR", "message": "Check whether each use of 'in practice' marks a distinct contrast."},
  {"rule_id": "banned-phrase", "severity": "ERROR", "message": "Common stock phrase. Keep it if it serves the reader, or replace empty wording with substance."},
  {"rule_id": "contrast-not-just", "severity": "WARN", "message": "Stock contrast formula. State the important claim directly."},
  {"rule_id": "from-to", "severity": "WARN", "message": "Common range slogan. Verify that the range conveys necessary information."},
  {"rule_id": "whether-you-are", "severity": "WARN", "message": "Broad audience setup. Name the actual audience or situation."},
  {"rule_id": "where-meets", "severity": "WARN", "message": "Generic positioning formula. State the combination directly."},
  {"rule_id": "x-redefined", "severity": "WARN", "message": "Generic headline formula."},
  {"rule_id": "say-goodbye-hello", "severity": "WARN", "message": "Slogan formula. Say what changes for the reader."},
  {"rule_id": "make-a-breeze", "severity": "WARN", "message": "Slogan formula. Name the task and what becomes easier."},
  {"rule_id": "next-level-slogan", "severity": "WARN", "message": "Slogan formula. Name the concrete improvement."},
  {"rule_id": "designed-to", "severity": "WARN", "message": "Often introduces intention instead of observable behavior."},
  {"rule_id": "built-to", "severity": "WARN", "message": "Often introduces intention instead of observable behavior."},
  {"rule_id": "analysis-unpack", "severity": "WARN", "message": "Use the analysis directly instead of announcing that the topic will be unpacked."},
  {"rule_id": "contrast-not-about", "severity": "WARN", "message": "Staged contrast formula. Keep only if it corrects a real misunderstanding."},
  {"rule_id": "negate-then-reveal", "severity": "WARN", "message": "Negate-then-reveal theater. State the positive claim directly."},
  {"rule_id": "negate-then-restate", "severity": "WARN", "message": "Two sentences appear to negate and restate one point. Compress the qualification."},
  {"rule_id": "empty-purpose-clause", "severity": "WARN", "message": "Purpose clause may contain a generic benefit. Replace it with an observable consequence."},
  {"rule_id": "two-beat-inflation", "severity": "WARN", "message": "Second-beat sentence may split one claim. Combine unless it develops a distinct point."},
  {"rule_id": "rule-of-three", "severity": "WARN", "message": "Three-part list. Confirm that the subject naturally has three relevant items."},
  {"rule_id": "self-answering-question", "severity": "WARN", "message": "Check whether this question helps the reader navigate or understand the answer."},
  {"rule_id": "standalone-verdict", "severity": "ERROR", "message": "Standalone verdict announces importance instead of explaining the consequence."},
  {"rule_id": "meta-signposting", "severity": "ERROR", "message": "Meta-signposting announces structure instead of carrying information."},
  {"rule_id": "mechanical-transition", "severity": "ERROR", "message": "Mechanical transition opener. Express the actual logical relation or remove it."},
  {"rule_id": "repeated-opener", "severity": "WARN", "message": "Sentence opener repeats three or more times. Vary the logic, not only the wording."},
  {"rule_id": "fragment-triplet", "severity": "WARN", "message": "Three consecutive short sentences or fragments create staged advertising cadence."},
  {"rule_id": "short-restatement", "severity": "WARN", "message": "Adjacent short sentences repeat a content word. Check for restatement or fake emphasis."},
  {"rule_id": "drumbeat-closers", "severity": "WARN", "message": "Consecutive paragraphs end with short verdict sentences. Vary the ending."},
  {"rule_id": "vague-attribution", "severity": "WARN", "message": "Vague attribution. Name and cite the source or remove the attribution."},
  {"rule_id": "absolute-claim", "severity": "WARN", "message": "Absolute claim. Confirm that the evidence and scope support it."},
  {"rule_id": "generic-emotion", "severity": "WARN", "message": "Generic emotional benefit. Explain the mechanism that earns it."},
  {"rule_id": "fake-pain", "severity": "WARN", "message": "Dramatic pain language. Use only when grounded in source material or a precise situation."},
  {"rule_id": "abstract-density", "severity": "WARN", "message": "High density of abstract marketing nouns. Replace one with a concrete mechanism or consequence."},
  {"rule_id": "em-dash", "severity": "ERROR", "message": "Check whether this dash suits the sentence and the applicable style."},
  {"rule_id": "spaced-en-dash", "severity": "ERROR", "message": "Check whether this spaced dash suits the sentence and the applicable style."},
  {"rule_id": "curly-quote", "severity": "ERROR", "message": "Keep this mark if it fits the applicable style. Use straight marks when the destination requires ASCII."},
  {"rule_id": "bold-in-prose", "severity": "WARN", "message": "Bold emphasis inside prose can read like generated formatting. Keep only when structure requires it."},
  {"rule_id": "inline-header-list", "severity": "WARN", "message": "Mechanical inline-header list. Use prose, a table, or a genuinely parallel list."},
  {"rule_id": "emoji-heading", "severity": "WARN", "message": "Emoji-decorated heading. Use an informative text heading."},
  {"rule_id": "quoted-emphasis", "severity": "WARN", "message": "Quoted word or short phrase used for emphasis. Check whether the quotation marks add meaning."},
  {"rule_id": "generic-cta", "severity": "WARN", "message": "Generic call to action. Name the action and its immediate result."},
  {"rule_id": "generic-heading", "severity": "WARN", "message": "Generic heading. Name the evidence, decision, result, or subject of the section."},
  {"rule_id": "broad-opening", "severity": "WARN", "message": "Broad industry opening. Start with a concrete problem, observation, result, or decision."},
];
export const RULE_BY_ID = new Map(rules.map((rule) => [rule.rule_id, rule]));

export const ABSTRACT_MARKETING_TERMS = new Set([
  "clarity", "confidence", "control", "efficiency", "growth", "impact",
  "insights", "intelligence", "journey", "mission", "opportunity", "possibilities",
  "potential", "productivity", "success", "transformation", "value", "vision",
]);

export const FATAL_PHRASES = new Set([
  "all-in-one", "as we all know", "at the end of the day",
  "built for the modern", "built to scale with you", "but that's not all",
  "circle back", "deep dive", "designed with you in mind",
  "double down", "everything you need to", "fast, flexible, and reliable",
  "focus on what matters most", "here's the thing", "here's what happened",
  "here's where it gets interesting", "in a world where", "in an era of",
  "in conclusion", "in today's fast-paced", "in today's world",
  "it is important to note", "it is worth mentioning", "it turns out",
  "it's important to note", "it's worth mentioning", "lean into",
  "let me be clear", "let's build something great", "let's dive in",
  "let's explore", "let's take a closer look", "make no mistake",
  "more than just", "moving forward", "navigate the challenges",
  "navigate the complexities", "needless to say", "now more than ever",
  "on the same page", "one-stop shop", "ready to get started",
  "reimagine the way", "simple, powerful, and secure", "so you can focus on what matters",
  "take a step back", "that's when we learned", "the future of",
  "the possibilities are endless", "this is where it gets interesting", "to sum up",
  "transform the way", "unpack the issue", "unpack the problem",
  "we understand that", "when it comes to", "without further ado",
  "without the hassle", "work smarter, not harder", "your partner in",
]);

export const FATAL_WORDS = new Set([
  "actually", "comprehensive", "cutting-edge", "delve", "effortlessly", "elevate",
  "empower", "facilitate", "foster", "fundamentally", "future-proof", "game-changer",
  "genuine", "genuinely", "harness", "innovative", "landscape", "leverage",
  "multifaceted", "next-generation", "pivotal", "realm", "revolutionize", "robust",
  "seamless", "straightforward", "streamline", "supercharge", "synergy", "tapestry",
  "testament", "transformative", "underscore", "unlock", "unparalleled", "utilize",
  "watershed", "world-class",
]);

export const GENERIC_CTA_LINES = new Set([
  "begin your journey", "book a call today", "contact us today", "discover more", "explore more", "explore possibilities",
  "get started", "learn more", "unlock access",
]);

export const GENERIC_HEADINGS = new Set([
  "conclusion", "final thoughts", "key takeaways", "looking ahead", "the challenge", "the journey",
  "the solution", "what comes next", "why it matters",
]);

export const MECHANICAL_OPENERS = new Set([
  "additionally", "furthermore", "moreover",
]);

export const STANDALONE_VERDICTS = new Set([
  "that changes everything", "that distinction matters", "that is critical", "that is important", "that matters", "that's critical",
  "that's important", "this changes everything", "this distinction matters", "this is important", "this matters",
]);

export const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at",
  "be", "but", "by", "for", "from", "had",
  "has", "have", "he", "her", "his", "i",
  "in", "is", "it", "its", "of", "on",
  "or", "our", "she", "that", "the", "their",
  "they", "this", "to", "was", "we", "were",
  "with", "you", "your",
]);

export const REGEX_RULES: [string, RegExp][] = [
  ["contrast-not-just", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))not\s+just(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])).{0,120}(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))but(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["from-to", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))from\s+(?=[^\d\s])[^\n.!?]{1,45}\s+to\s+[^\n.!?]{1,45}/giu],
  ["whether-you-are", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))whether\s+you(?:'re| are)\s+(?:a|an)\s+[^.!?\n]{1,60}?\s+or\s+(?:a|an)(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["where-meets", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))where\s+[^\n.!?]{1,50}\s+meets\s+[^\n.!?]{1,50}/giu],
  ["x-redefined", /^[^\n.!?]{1,60},\s*redefined\.?$/gimu],
  ["say-goodbye-hello", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))say\s+(?:goodbye|hello)\s+to(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["make-a-breeze", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))make\s+\S+\s+a\s+breeze(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["next-level-slogan", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))take\s+your\s+[\p{L}\p{N}_-]+(?:\s+[\p{L}\p{N}_-]+)?\s+to\s+the\s+next\s+level(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["designed-to", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))designed\s+to(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["built-to", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))built\s+to(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["analysis-unpack", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))unpack(?:ing)?\s+(?:the|this|that|a)\s+(?:problem|issue|topic|idea|question|concept|argument|challenge)(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["contrast-not-about", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))(?:this|it)\s+is(?:n't| not)\s+about(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_])).{0,160}(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))(?:it is|it's)\s+about(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["negate-then-reveal", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))(?:this|that|it|the\s+[\p{L}\p{N}_]+(?:\s+[\p{L}\p{N}_]+)?)\s+(?:is|was)(?:n't| not)(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))[^.!?]{1,120}[.!?]\s*(?:this|that|it)\s+(?:is|was)(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["negate-then-restate", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))that\s+(?:doesn't|does not|didn't|did not|isn't|is not)(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))[^.!?]{1,100}[.!?]\s*it\s+(?:does|did|is|makes)(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["empty-purpose-clause", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))so\s+you\s+can(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))|(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))help(?:ing|s)?\s+you(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))|(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))enabling\s+teams\s+to(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))|(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))giving\s+you\s+the\s+freedom\s+to(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["two-beat-inflation", /(?:^|(?<=[.!?]\s))It\s+(?:(?:is|was|does|did|can|will)\s+)?also(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/gmu],
  ["rule-of-three", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))([A-Za-z][\p{L}\p{N}_'-]{1,24})\s*,\s*([A-Za-z][\p{L}\p{N}_'-]{1,24})\s*,\s*(?:and|or)\s+([A-Za-z][\p{L}\p{N}_'-]{1,24})(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["meta-signposting", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))(?:it(?:'s| is) worth being specific about why|the real problem was|before we continue,? it helps to understand|the next section (?:shows|explains|covers)|in practice,? this meant)(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["vague-attribution", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))(?:(?:industry observers|experts|many teams|many companies)\s+(?:say|note|agree|believe|argue|suggest)|some argue|it is widely (?:accepted|believed) that|research (?:shows|suggests)|studies (?:show|suggest))(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["absolute-claim", /(?:(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))(?:always|never|guaranteed|guarantee)(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))|(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))100%)/giu],
  ["generic-emotion", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))(?:peace of mind|feel confident|complete confidence|total control)(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["fake-pain", /(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))(?:nightmare|chaos|drowning in|painful process|frustrating process)(?:(?<![\p{L}\p{N}_])(?=[\p{L}\p{N}_])|(?<=[\p{L}\p{N}_])(?![\p{L}\p{N}_]))/giu],
  ["em-dash", /—/gu],
  ["spaced-en-dash", /(?<=\s)\u2013(?=\s)/gu],
  ["curly-quote", /[‘’“”]/gu],
  ["bold-in-prose", /\*\*[^*\n]{1,80}\*\*/gu],
  ["inline-header-list", /^[ \t]*[-*+][ \t]+\*\*[^*\n]{1,60}:\*\*/gmu],
];

export const WORD_RE = /[\p{L}\p{N}_][\p{L}\p{N}_'-]*(?<=[\p{L}\p{N}_])/gu;
export const EMOJI_RE = /[\u{1F300}-\u{1FAFF}☀-➿]/u;
export const HEADING_RE = /^\s{0,3}#{1,6}\s+(.+?)\s*$/;
