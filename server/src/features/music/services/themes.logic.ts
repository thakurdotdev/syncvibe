// Stable keys are also saved in Ask routines. Keep the descriptive phrases independent of
// artist names and audio properties: lyrics don't tell us a recording's tempo or sound.
const definitions = {
  longing: [
    'Missing someone',
    'missing someone|missing you|miss you|miss her|miss him|longing|yearning|wish you were here|come back to me|without you|waiting for you|tere bina|tum bin|teri yaad|yaad aati|yaad aaye|intezaar|intazar|तेरे बिना|तुम बिन|तेरी याद|याद आती|इंतज़ार|तेरी कमी|तेरी यादें',
  ],
  heartbreak: [
    'Heartbreak and separation',
    'breakup|breakups|break up|heartbreak|heartbroken|broken heart|broke my heart|left me|we fell apart|letting you go|goodbye forever|parted ways|separation|leaving forever|growing apart|judaai|judai|bewafa|bichhad|dil toota|dil tut gaya|जुदाई|बेवफ़ा|बेवफा|बिछड़|दिल टूटा',
  ],
  unrequited: [
    'One-sided love',
    'unrequited love|one sided love|never loved me|doesn t love me back|doesn t love you back|don t love me back|can t make you love me|ek tarfa|ektarfa|एक तरफा|इक तरफा',
  ],
  healing: [
    'Moving on and starting over',
    'moving on|moved on|move on|starting over|start again|new beginning|new beginnings|healing|let it go|letting go|phir se jeena|nayi shuruaat|नई शुरुआत|फिर से जीना',
  ],
  home: [
    'Missing home and family',
    'missing home|miss home|homesick|homesickness|back home|take me home|my hometown|ghar ki yaad|ghar aaja|apna ghar|वतन|घर की याद|घर आजा|मेरा गाँव',
  ],
  nostalgia: [
    'Childhood and memories',
    'nostalgia|nostalgic|childhood|memories|remember when|old days|growing up|those days|bachpan|purani yaadein|yaadein|बचपन|यादें|पुराने दिन',
  ],
  rain: [
    'Rain and monsoon',
    'rain|rains|rainy|raining|raindrops|monsoon|baarish|barish|barsaat|barsat|saawan|sawan|बारिश|बरसात|सावन',
  ],
  night: ['Late nights', 'night|nights|midnight|moonlight|raat|raatein|रात|रातें|चाँदनी'],
  hope: [
    'Hope and resilience',
    'hope|hopeful|keep going|hold on|never give up|rise again|better days|new dawn|hausla|ummeed|umeed|हौसला|उम्मीद|आशा',
  ],
  lonely: [
    'Feeling alone',
    'lonely|loneliness|all alone|feeling alone|nobody knows|tanhai|tanha|tanhaai|akela|अकेला|तन्हा|तन्हाई',
  ],
  friendship: ['Friendship', 'friendship|friends|best friend|dosti|yaari|दोस्ती|यारी'],
  love: [
    'Falling in love',
    'love|falling in love|romance|romantic|pyaar|pyar|mohabbat|ishq|इश्क|इश्क़|प्यार|मोहब्बत',
  ],
  sadness: [
    'Sadness and grief',
    'sad|sadness|grief|tears|crying|sorrow|aansoo|aansu|dard|udaas|दर्द|आँसू|उदास',
  ],
} as const;
export type Theme = keyof typeof definitions;
export const themeKeys = Object.keys(definitions) as Theme[];
export const themeLabel = (key: Theme) => definitions[key][0];
export const isTheme = (value: unknown): value is Theme =>
  typeof value === 'string' && Object.hasOwn(definitions, value);
const phrases = themeKeys.map((key) => ({
  key,
  terms: definitions[key][1].split('|').map((t) => ' ' + t.normalize('NFKC') + ' '),
}));

export const exactTheme = (text: string) =>
  phrases.some(({ terms }) => terms.includes(' ' + text.toLowerCase().normalize('NFKC') + ' '));

export function themesOf(text: string) {
  const normalized =
    ' ' +
    text
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ') +
    ' ';
  const keys = phrases
    .flatMap(({ key, terms }) => {
      const positions = terms.map((term) => normalized.indexOf(term)).filter((i) => i >= 0);
      return positions.length ? [{ key, index: Math.min(...positions) }] : [];
    })
    .sort((a, b) => a.index - b.index)
    .map((item) => item.key);
  return keys.filter((k) => !(k === 'love' && keys.includes('unrequited')));
}

export function unitVector(input: unknown): number[] | null {
  if (
    !Array.isArray(input) ||
    input.length < 2 ||
    input.length > 4096 ||
    !input.every(Number.isFinite)
  )
    return null;
  const norm = Math.hypot(...input);
  return norm && Number.isFinite(norm) ? input.map((x) => x / norm) : null;
}

function cosine(a: number[], b: number[]) {
  return a.length === b.length ? a.reduce((score, x, i) => score + x * b[i]!, 0) : 0;
}

// Only infer themes that stand out from the model's background similarity to all labels.
export function nearestThemes(song: number[], anchors: number[][]) {
  const scores = anchors.map((anchor) => cosine(song, anchor));
  const mean = scores.reduce((sum, s) => sum + s, 0) / scores.length;
  return themeKeys
    .filter((_, i) => scores[i]! >= Math.max(0.35, mean + 0.08))
    .sort((a, b) => scores[themeKeys.indexOf(b)]! - scores[themeKeys.indexOf(a)]!)
    .slice(0, 2);
}

export type Meaning = { themes: Theme[]; embedding: number[] | null; version: string };
export function affinity(a: Meaning, b: Meaning) {
  const shared = a.themes.filter((k) => b.themes.includes(k)).length;
  const overlap = shared / Math.max(1, Math.sqrt(a.themes.length * b.themes.length));
  const similarity =
    a.embedding && b.embedding && a.version === b.version
      ? Math.max(0, (cosine(a.embedding, b.embedding) - 0.65) / 0.35)
      : 0;
  return Math.min(1, Math.max(overlap, similarity));
}
