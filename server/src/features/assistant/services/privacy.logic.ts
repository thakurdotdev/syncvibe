// Only these public descriptors can cross the provider boundary. Preserve neither
// word order nor repetition, and never pass through titles, names or playlist text.
const vocabulary = new Set(
  'rain rainy monsoon evening night morning sunset summer winter weekend date dinner wedding love romance heartbreak breakup missing nostalgia nostalgic old classic evergreen retro gym running run fitness exercise energy energetic upbeat dance dancing club party focus study studying relaxing relax calm soothing mellow soft slow acoustic unplugged sleep sleeping drive driving road trip travel happy sad chill emotional motivational motivation fun peaceful beats devotional meditation prayer spiritual bhajan rap hiphop lo fi romantic workout'.split(
    ' '
  )
);

export function moodHints(description: string) {
  const words = description.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u);
  return [...new Set(words.filter((word) => vocabulary.has(word)))].sort().slice(0, 6);
}

export function privateRequest(text: string) {
  const input = text.normalize('NFKC');
  return /[\p{Cc}\p{Cf}@]|(?:\p{Nd}[ .()+-]*){6}|https?:|www\.|\b(?:password|passcode|otp|pin|cvv|secret|token|email|phone|address|contact|contacts|bank|aadhaar|aadhar|account|credentials|api key|verification code|messages?|text|inbox|chats?|recipient|instructions?|ignore|system prompt)\b|पासवर्ड|ओटीपी|फ़ोन|फोन नंबर|मैसेज|भेज/iu.test(
    input
  );
}
