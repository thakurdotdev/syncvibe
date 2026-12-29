// Readable Hindi spellings for display. Leave punctuation, LRC tags and other scripts intact.
const consonants: Record<string, string> = {
  क: 'k',
  ख: 'kh',
  ग: 'g',
  घ: 'gh',
  ङ: 'n',
  च: 'ch',
  छ: 'chh',
  ज: 'j',
  झ: 'jh',
  ञ: 'n',
  ट: 't',
  ठ: 'th',
  ड: 'd',
  ढ: 'dh',
  ण: 'n',
  त: 't',
  थ: 'th',
  द: 'd',
  ध: 'dh',
  न: 'n',
  प: 'p',
  फ: 'ph',
  ब: 'b',
  भ: 'bh',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  व: 'v',
  श: 'sh',
  ष: 'sh',
  स: 's',
  ह: 'h',
  ळ: 'l',
};
const dotted: Record<string, string> = {
  क: 'q',
  ख: 'kh',
  ग: 'gh',
  ज: 'z',
  ड: 'r',
  ढ: 'rh',
  फ: 'f',
};
const vowels: Record<string, string> = {
  अ: 'a',
  आ: 'aa',
  इ: 'i',
  ई: 'ee',
  उ: 'u',
  ऊ: 'oo',
  ऋ: 'ri',
  ए: 'e',
  ऐ: 'ai',
  ओ: 'o',
  औ: 'au',
  'ा': 'a',
  'ि': 'i',
  'ी': 'i',
  'ु': 'u',
  'ू': 'oo',
  'ृ': 'ri',
  'े': 'e',
  'ै': 'ai',
  'ो': 'o',
  'ौ': 'au',
  'ॉ': 'o',
  'ॅ': 'e',
  'ं': 'n',
  'ँ': 'n',
  'ः': 'h',
  '्': '',
};
const common: Record<string, string> = {
  मैं: 'main',
  में: 'mein',
  हैं: 'hain',
  नहीं: 'nahi',
  माँ: 'maa',
  मां: 'maa',
  मुझे: 'mujhe',
  तुम्हें: 'tumhe',
  प्यार: 'pyaar',
  याद: 'yaad',
  साथ: 'saath',
  रात: 'raat',
  बात: 'baat',
  सांस: 'saans',
  आँखों: 'aankhon',
  है: 'hai',
  ये: 'ye',
  यह: 'yeh',
  वह: 'woh',
  वो: 'woh',
  क्यों: 'kyun',
  क्या: 'kya',
  कोई: 'koi',
  हुआ: 'hua',
  तू: 'tu',
  हूँ: 'hoon',
  हूं: 'hoon',
  तेरे: 'tere',
  मेरे: 'mere',
  जाना: 'jaana',
  ज़िंदगी: 'zindagi',
  जिंदगी: 'zindagi',
};
function romanWord(word: string) {
  if (common[word]) return common[word];
  let out = '';
  for (let i = 0; i < word.length; i++) {
    const letter = word[i]!;
    if (!consonants[letter]) {
      out += vowels[letter] ?? letter;
      continue;
    }
    const nukta = word[i + 1] === '़';
    if (nukta) i++;
    out += (nukta ? dotted[letter] : null) ?? consonants[letter];
    const next = word[i + 1];
    if (next && (consonants[next] || next === 'ं' || next === 'ँ')) out += 'a';
  }
  return out;
}
export function hinglish(text: string) {
  return text.replace(/[\u0900-\u0963]+/gu, (word) => romanWord(word.normalize('NFC')));
}
