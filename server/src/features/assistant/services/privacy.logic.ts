// Basic mode only shares allowlisted descriptors and public catalog metadata.
const vocabulary = new Set(
  'rain rainy monsoon evening night morning sunset summer winter weekend date dinner wedding love romance heartbreak breakup missing nostalgia nostalgic old classic evergreen retro gym running run fitness exercise energy energetic upbeat dance dancing club party focus study studying relaxing relax calm soothing mellow soft slow acoustic unplugged sleep sleeping drive driving road trip travel happy sad chill emotional motivational motivation fun peaceful beats devotional meditation prayer spiritual bhakti bhajan bhajans rap hiphop lo fi romantic workout'.split(
    ' '
  )
);

export function moodHints(description: string) {
  const words = description.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u);
  return [...new Set(words.filter((word) => vocabulary.has(word)))].sort().slice(0, 6);
}

export function privateRequest(text: string, allowDraft = false) {
  const input = text.normalize('NFKC');
  if (!allowDraft && /\b(?:messages?|text|recipient)\b|मैसेज|भेज/iu.test(input)) return true;
  return /[\p{Cc}\p{Cf}@]|(?:\p{Nd}[ .()+-]*){6}|https?:|www\.|\b(?:password|passcode|otp|pin|cvv|secret|token|email|phone|address|contact|contacts|bank|aadhaar|aadhar|account|credentials|api key|verification code|inbox|chats?|instructions?|ignore|system prompt)\b|पासवर्ड|ओटीपी|फ़ोन|फोन नंबर/iu.test(
    input
  );
}
