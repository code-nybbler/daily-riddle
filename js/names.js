// Which nicknames are allowed. firestore.rules repeats the check, because a check in
// the page alone can be bypassed. After changing a list, run `npm test`: it prints the
// functions to paste into firestore.rules, which then has to be published again.

// Blocked anywhere in a name. Keep words that appear inside real names out of this list.
const ANYWHERE = [
  'fuck', 'phuck', 'cunt', 'nigger', 'nigga', 'faggot', 'bitch', 'whore', 'slut', 'pussy', 'penis',
  'vagina', 'dildo', 'jizz', 'bastard', 'asshole', 'arsehole', 'dickhead', 'cocksuck', 'blowjob',
  'handjob', 'bullshit', 'hitler',
];

// Blocked only as a whole word, so that Cassandra, Hancock, Nazia, Shital and Porntip can play.
// Dick is not listed because it is a real name.
const WHOLE_WORD = [
  'ass', 'asses', 'arse', 'anal', 'anus', 'boob', 'boobs', 'cock', 'cocks', 'coon', 'cum', 'chink', 'dicks',
  'fag', 'fags', 'fck', 'homo', 'milf', 'nazi', 'nazis', 'orgasm', 'paki', 'piss', 'porn', 'porno', 'pornstar',
  'rape', 'raper', 'rapist', 'retard', 'retarded', 'sex', 'sexy', 'shit', 'shits', 'shitty', 'shithead', 'shitface',
  'spic', 'tit', 'tits', 'titties', 'tranny', 'twat', 'wank', 'wanker',
];

// Lookalike characters, and accents, that count as the letter. 1 and l both become i.
const LOOKALIKES = [
  ['[4áàâäãå]', 'a'], ['ç', 'c'], ['[3éèêë]', 'e'], ['[1líìîï]', 'i'], ['ñ', 'n'],
  ['[0óòôöõ]', 'o'], ['5', 's'], ['7', 't'], ['[vúùûü]', 'u'],
];
const fold = (text) => LOOKALIKES.reduce((t, [from, to]) => t.replace(new RegExp(from, 'gu'), to), text.toLowerCase());

// Repeated letters count as one, so each letter gets a +.
const either = (words, between) => words.map((w) => [...fold(w)].map((c) => `${c}+`).join(between)).join('|');
const wholeWord = (words) => `(^|.*[^\\p{L}])(${words})([^\\p{L}].*|$)`;

// Patterns match a whole string and are short enough (4096 characters) for Firestore rules.
const ALLOWED = "[\\p{L}\\p{M}\\p{N} .'_-]+";
const JOINED = `.*(${either(ANYWHERE, '')}).*`; // punctuation removed
const SPACED = wholeWord(either([...ANYWHERE, ...WHOLE_WORD], ' ')); // f u c k
const WORDS = wholeWord(either(WHOLE_WORD, ''));

const matches = (text, pattern) => new RegExp(`^(${pattern})$`, 'u').test(text);

/** Null if the name is fine, otherwise what to tell the player. */
export function nameProblem(name) {
  if (!matches(name, ALLOWED)) return "Use only letters, numbers, spaces and . ' _ - in your name.";
  const folded = fold(name);
  const joined = folded.replace(/[.'_-]+/g, '');
  const spaced = folded.replace(/[ .'_-]+/g, ' ');
  if (matches(joined, JOINED) || matches(spaced, SPACED) || matches(spaced, WORDS)) {
    return 'That name is not allowed here. Please pick another.';
  }
  return null;
}

/** The matching functions for firestore.rules. */
export function rulesFunctions() {
  const q = (p) => `"${p.replaceAll('\\', '\\\\')}"`;
  return `function cleanName(name) {
      return name.matches(${q(ALLOWED)}) && cleanFolded(foldName(name));
    }
    function foldName(name) {
      return name.lower()${LOOKALIKES.map(([from, to]) => `.replace(${q(from)}, ${q(to)})`).join('')};
    }
    function cleanFolded(name) {
      return !name.replace("[.'_-]+", "").matches(${q(JOINED)})
        && !name.replace("[ .'_-]+", " ").matches(${q(SPACED)})
        && !name.replace("[ .'_-]+", " ").matches(${q(WORDS)});
    }`;
}
