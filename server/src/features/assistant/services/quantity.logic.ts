// Only consume a quantity next to a collection description. "One" and "7 Rings" are titles.
const quantities = new Map<string, number>();
for (const vocabulary of [
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty',
  'shunya ek do teen chaar paanch chhe saat aath nau das gyarah barah terah chaudah pandrah solah satrah atharah unnis bees',
  'शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस बीस',
]) {
  vocabulary.split(' ').forEach((word, i) => quantities.set(word, i));
}
for (const [i, tens] of ['twenty', 'thirty', 'forty', 'fifty'].entries()) {
  quantities.set(tens, 20 + 10 * i);
  for (const unit of ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']) {
    quantities.set(tens + ' ' + unit, 20 + 10 * i + quantities.get(unit)!);
  }
}
for (const [word, value] of Object.entries({
  char: 4,
  panch: 5,
  पांच: 5,
  pachis: 25,
  pachchis: 25,
  पच्चीस: 25,
  tees: 30,
  तीस: 30,
  chalis: 40,
  चालीस: 40,
  pachas: 50,
  पचास: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
})) {
  quantities.set(word, value);
}

export function numberOf(token: string) {
  return /^\d+$/.test(token)
    ? Number(token)
    : quantities.get(token.toLowerCase().replace('-', ' '));
}

export function takeCount(text: string) {
  const parts = text.split(' ');
  for (let i = 0; i < parts.length; i++) {
    // Hindi places the number after the artist. Don't read a surname such as "Das" as ten.
    if (i > 0 && !/^(?:ke|ki|के|की|top|first)$/i.test(parts[i - 1]!)) continue;
    if (/^one$/i.test(parts[i]!) && /^direction$/i.test(parts[i + 1] ?? '')) continue;
    const pair = parts.slice(i, i + 2).join(' ');
    const compound = numberOf(pair);
    const count = compound ?? numberOf(parts[i]!);
    if (count === undefined) continue;
    parts.splice(i, compound !== undefined ? 2 : 1);
    if (i && /^(?:top|first)$/i.test(parts[i - 1]!)) parts.splice(i - 1, 1);
    return { text: parts.join(' '), count };
  }
  return { text, count: undefined };
}
