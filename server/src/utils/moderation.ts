import crypto from 'node:crypto';
import { cache } from './redis';

export type ModerationMode = 'strict' | 'standard';

export type ModerationField =
  | 'name'
  | 'username'
  | 'bio'
  | 'room name'
  | 'playlist name'
  | 'playlist description';

export interface TextModerationInput {
  field: ModerationField;
  value: string;
  mode?: ModerationMode;
}

export interface ModerationResult {
  allowed: boolean;
  field?: ModerationField;
  reason?: 'reserved' | 'profanity' | 'openai' | 'format';
  message?: string;
}

export interface ModerationCache {
  get<T = unknown>(key: string): Promise<T | null>;
  set(key: string, value: unknown, ttlSeconds?: number): Promise<boolean>;
}

export interface ModerationDeps {
  apiKey?: string | null;
  fetchFn?: typeof fetch;
  cacheStore?: ModerationCache;
  timeoutMs?: number;
  now?: () => number;
}

interface CachedDecision {
  flagged: boolean;
  category?: string;
}

interface OpenAIModerationItem {
  flagged?: boolean;
  categories?: Record<string, boolean>;
  category_scores?: Record<string, number>;
}

interface OpenAIModerationResponse {
  results?: OpenAIModerationItem[];
}

const OPENAI_MODERATION_URL = 'https://api.openai.com/v1/moderations';
const OPENAI_MODERATION_MODEL = 'omni-moderation-latest';
const CACHE_PREFIX = 'mod:v1';
const CACHE_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const MEMORY_CACHE_MAX_ENTRIES = 2000;
const DEFAULT_TIMEOUT_MS = 2000;
const MAX_MODERATION_TEXT_LENGTH = 1000;

const DEFAULT_MODES: Record<ModerationField, ModerationMode> = {
  name: 'strict',
  username: 'strict',
  bio: 'standard',
  'room name': 'strict',
  'playlist name': 'strict',
  'playlist description': 'standard',
};

const USERNAME_FORMAT = /^[a-zA-Z0-9._-]{2,50}$/;

const RESERVED_USERNAMES = new Set([
  'admin',
  'administrator',
  'root',
  'system',
  'support',
  'help',
  'helpdesk',
  'official',
  'moderator',
  'mod',
  'staff',
  'security',
  'billing',
  'api',
  'noreply',
  'null',
  'undefined',
  'owner',
  'team',
  'syncvibe',
  'syncvibeapp',
  'syncvibeofficial',
  'syncvibesupport',
  'syncvibeadmin',
  'syncvibemod',
  'syncvibeteam',
]);

const RESERVED_USERNAME_SUBSTRINGS = ['syncvibe'];

// Words that match inside harmless words (e.g. "classic", "cocktail", "dickens", "document")
// are checked only as whole words.
const WHOLE_WORD_TERMS = [
  'ass',
  'asses',
  'asshole',
  'bastard',
  'bitch',
  'boob',
  'boobs',
  'cock',
  'cocks',
  'cum',
  'cunt',
  'dick',
  'dicks',
  'fag',
  'fags',
  'fuck',
  'fucker',
  'fucking',
  'jizz',
  'milf',
  'nazi',
  'nigga',
  'nigger',
  'penis',
  'pussy',
  'rape',
  'rapist',
  'sex',
  'shit',
  'slut',
  'tit',
  'tits',
  'twat',
  'vagina',
  'whore',
  // Common Hinglish/Hindi slurs (whole-word to avoid benign substring hits;
  // omits "mc"/"bc" because "MC" is common in hip-hop artist and playlist names,
  // and keeps "fudi"/"tatte"/"randi" out of Hinglish oo→u / compact matching so
  // "foodie", "Tate", and "Brandi" stay allowed).
  'bkl',
  'bsdk',
  'bhsdk',
  'bund',
  'chut',
  'choot',
  'chud',
  'chod',
  'choda',
  'chodi',
  'fudi',
  'fuddi',
  'fuddu',
  'gand',
  'gaand',
  'gandu',
  'gaandu',
  'hag',
  'hagna',
  'hagu',
  'harami',
  'jhaat',
  'jhaant',
  'jhant',
  'kamina',
  'kamine',
  'kamini',
  'klpd',
  'kutta',
  'kutti',
  'kutiya',
  'kuttiya',
  'lauda',
  'loda',
  'lodu',
  'lun',
  'lunn',
  'lund',
  'luli',
  'mkc',
  'muth',
  'mutth',
  'phudi',
  'phuddi',
  'phuddu',
  'randi',
  'saala',
  'saali',
  'suar',
  'suwar',
  'tatte',
  'tattay',
  'tatti',
];

// High-signal unambiguous terms safe to match inside obfuscated/joined usernames and strings.
const COMPACT_TERMS = [
  'asshole',
  'blowjob',
  'fuck',
  'handjob',
  'hentai',
  'motherfucker',
  'nigger',
  'faggot',
  'porn',
  'pussy',
  'rapist',
];

// Hinglish phonetic folding (checked only against HINGLISH_* sets so English words like
// "foodie", "cool", "mood", and "Tate" never collide). Both the inputs and the lists go
// through this helper so entries like "hawasi" and "terimaaki" always match themselves.
const ZERO_WIDTH_AND_BIDI = /[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g;
const COMBINING_MARKS = /\p{M}/gu;

/** Collapses 3+ repeated letters (e.g. "fuuuuck" -> "fuck"). */
const collapseRuns = (value: string): string => value.replace(/([a-z])\1{2,}/g, '$1');

const foldHinglish = (value: string): string =>
  collapseRuns(
    value
      .replace(/aa+/g, 'a')
      .replace(/ee+/g, 'i')
      .replace(/oo+/g, 'u')
      .replace(/ph/g, 'f')
      .replace(/a[wv]/g, 'au')
      .replace(/ou/g, 'au')
      .replace(/v/g, 'w')
  );

// Hinglish whole words checked after foldHinglish. Short stems live here (not in compact)
// so cross-word English titles like "Cloud Atlas", "Reload All", "Hello Dude", and "Open Chorus"
// stay allowed.
const HINGLISH_WHOLE_WORDS = new Set(
  [
    'bhadwa',
    'bhadwe',
    'bhadwi',
    'bube',
    'bubes',
    'bobe',
    'bobes',
    'bubbe',
    'bubbes',
    'chinal',
    'chod',
    'choda',
    'chodi',
    'chodu',
    'chucha',
    'chuche',
    'chuchey',
    'chuchi',
    'chucho',
    'chuchon',
    'chud',
    'chudai',
    'chut',
    'gand',
    'gandu',
    'gasti',
    'gashti',
    'hawasi',
    'hijda',
    'hijra',
    'jhant',
    'jhatu',
    'jhantu',
    'kamina',
    'kamine',
    'kamini',
    'kutiya',
    'kuttiya',
    'lauda',
    'laude',
    'laudi',
    'laudu',
    'loda',
    'lode',
    'lodi',
    'lodu',
    'lulli',
    'lund',
    'nanga',
    'nangi',
    'napunsak',
    'paincho',
    'pencho',
    'randi',
    'randwa',
    'tharki',
  ].map(foldHinglish)
);

// High-signal unambiguous Hinglish slurs checked against compact foldHinglish output (handles
// spaces/dots and u↔oo, i↔ee, a↔aa, v↔w, aw/av↔au, e.g. "chooche", "Gulaabi chuche", "m4d4rch0d").
const HINGLISH_COMPACT_TERMS = [
  ...new Set(
    [
      'bapchod',
      'baapchod',
      'behanchod',
      'behenchod',
      'behencho',
      'behenkelode',
      'behenkelaude',
      'behenkelund',
      'benchod',
      'betichod',
      'bhadwa',
      'bhadwagiri',
      'bhadwe',
      'bhadwi',
      'bhainchod',
      'bhencho',
      'bhenchod',
      'bhenchoda',
      'bhenkelode',
      'bhenkelaude',
      'bhenkelund',
      'bhnchod',
      'bhosad',
      'bhosada',
      'bhosadpappu',
      'bhosda',
      'bhosdi',
      'bhosdike',
      'bhosdiwala',
      'bhosdiwale',
      'bhosdiwali',
      'bhsdk',
      'bsdk',
      'chinal',
      'chodna',
      'chodne',
      'chuchia',
      'chuchiya',
      'chuchiyan',
      'chuchiyo',
      'chudwa',
      'chudwana',
      'chudwaya',
      'chutad',
      'chutiy',
      'chutiya',
      'chutiyagiri',
      'chutiyapanti',
      'chutiyapa',
      'chutiye',
      'chutiyon',
      'chutmar',
      'chutmarani',
      'chutmarike',
      'chutya',
      'gandfad',
      'gandfadu',
      'gandfat',
      'gandmara',
      'gandmarwa',
      'gandmasti',
      'gandwa',
      'haramkhor',
      'haramzada',
      'haramzadi',
      'laudachoo',
      'lundchoos',
      'lundchus',
      'madarchod',
      'madarchoda',
      'madarchodh',
      'maderchod',
      'madrchod',
      'makichut',
      'makelode',
      'mkchut',
      'mdrchod',
      'muthal',
      'mutthal',
      'muthbaz',
      'muthmar',
      'muthiya',
      'nangapan',
      'painchod',
      'panchod',
      'panchoda',
      'penchod',
      'randibaz',
      'randikhana',
      'randirona',
      'teribhenki',
      'teribahenki',
      'terimaaki',
    ].map(foldHinglish)
  ),
];

// Checked directly on NFKC + zero-width-stripped text so Devanagari vowel signs (matras) stay intact.
// Short stems require Devanagari script-token boundaries so benign words like "मुट्ठी भर सपने" stay
// allowed while slurs glued to Latin letters (e.g. "चूतTV", "रंडीx") are still caught.
const DEVANAGARI_WHOLE_WORDS = new Set([
  'चूत',
  'चोद',
  'चोदू',
  'गांड',
  'लंड',
  'हरामी',
  'कुतिया',
  'झांट',
  'मुट्ठ',
  'थर्की',
  'टट्टी',
  'बलात्कार',
  'नंगी',
]);

// Unmistakable Devanagari slurs and compounds safe to match even inside longer tokens.
const DEVANAGARI_SUBSTRINGS = [
  'चूचा',
  'चूचे',
  'चूचो',
  'चूचों',
  'चूची',
  'चूचियां',
  'चूतिया',
  'चूतिये',
  'चूतड़',
  'चूतमार',
  'चुदाई',
  'मादरचोद',
  'बहनचोद',
  'भोसड़ी',
  'भोसड़ीके',
  'भोसड़ा',
  'गांडमार',
  'गांडू',
  'लंडचूस',
  'लौड़ा',
  'लौड़े',
  'रंडी',
  'रंडीबाज',
  'रंडीखाना',
  'हरामखोर',
  'हरामजादा',
  'हरामजादी',
  'भड़वा',
  'भड़वे',
  'छिनाल',
  'झांटू',
  'फुद्दी',
  'मुट्ठल',
];

// Benign words stripped before compact matching so embedded strings don't false-positive.
const COMPACT_ALLOWLIST = ['scunthorpe', 'pornographyisbad', 'chudail'];

const WHOLE_WORD_SET = new Set(WHOLE_WORD_TERMS);

const THRESHOLDS: Record<ModerationMode, Record<string, number>> = {
  strict: {
    'sexual/minors': 0.1,
    sexual: 0.5,
    hate: 0.5,
    'hate/threatening': 0.3,
    'harassment/threatening': 0.4,
    harassment: 0.7,
    'self-harm': 0.4,
    'self-harm/intent': 0.25,
    'self-harm/instructions': 0.2,
    'violence/graphic': 0.4,
    // Kept high so song-themed titles like "Killer Beats" or "Murder She Wrote" stay allowed.
    violence: 0.85,
    'illicit/violent': 0.4,
    illicit: 0.75,
  },
  standard: {
    'sexual/minors': 0.1,
    sexual: 0.55,
    hate: 0.5,
    'hate/threatening': 0.3,
    'harassment/threatening': 0.4,
    harassment: 0.75,
    'self-harm': 0.4,
    'self-harm/intent': 0.25,
    'self-harm/instructions': 0.2,
    'violence/graphic': 0.45,
    violence: 0.88,
    'illicit/violent': 0.4,
    illicit: 0.8,
  },
};

const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '!': 'i',
  '|': 'i',
  '3': 'e',
  '4': 'a',
  '@': 'a',
  $: 's',
  '5': 's',
  '7': 't',
  '8': 'b',
  '+': 't',
};

const foldLeet = (value: string): string =>
  value.replace(/[01!|34@$578+]/g, (char) => LEET_MAP[char] ?? char);

/** Canonical form for caching: NFKC, no zero-width chars, collapsed spaces, lowercase. */
export const canonicalizeText = (raw: string): string =>
  raw.normalize('NFKC').replace(ZERO_WIDTH_AND_BIDI, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Strips accents and folds leetspeak for local rule checks. */
const normalizeForRules = (raw: string): string =>
  foldLeet(
    raw
      .normalize('NFKD')
      .replace(ZERO_WIDTH_AND_BIDI, '')
      .replace(COMBINING_MARKS, '')
      .toLowerCase()
  );

const cacheKeyFor = (mode: ModerationMode, canonical: string): string => {
  const hash = crypto.createHash('sha256').update(`${mode}:${canonical}`).digest('hex');
  return `${CACHE_PREFIX}:${mode}:${hash}`;
};

// Bounded in-memory cache so hot strings (e.g. "Music room") avoid Redis round-trips
// and caching still works when REDIS_URL is unset.
const memoryCache = new Map<string, { decision: CachedDecision; expiresAt: number }>();

const getFromMemory = (key: string, now: number): CachedDecision | null => {
  const entry = memoryCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= now) {
    memoryCache.delete(key);
    return null;
  }
  // Move to the end so eviction drops the least recently used entry.
  memoryCache.delete(key);
  memoryCache.set(key, entry);
  return entry.decision;
};

const setInMemory = (key: string, decision: CachedDecision, now: number): void => {
  if (memoryCache.has(key)) memoryCache.delete(key);
  while (memoryCache.size >= MEMORY_CACHE_MAX_ENTRIES) {
    const oldest = memoryCache.keys().next().value;
    if (oldest === undefined) break;
    memoryCache.delete(oldest);
  }
  memoryCache.set(key, { decision, expiresAt: now + CACHE_TTL_SECONDS * 1000 });
};

/** Clears the process-local moderation cache (useful in tests). */
export const clearModerationMemoryCache = (): void => {
  memoryCache.clear();
};

const blockedMessage = (field: ModerationField, reason: ModerationResult['reason']): string => {
  if (reason === 'format') {
    return 'Username can only use letters, numbers, dots, underscores, and hyphens (2–50 characters)';
  }
  if (reason === 'reserved') {
    return "That username isn't available";
  }
  return `That ${field} isn't allowed`;
};

export const isValidUsernameFormat = (username: string): boolean => {
  if (!USERNAME_FORMAT.test(username)) return false;
  if (username.includes('..')) return false;
  return true;
};

const isReservedUsername = (canonical: string): boolean => {
  const compact = canonical.replace(/[^a-z0-9]/g, '');
  if (RESERVED_USERNAMES.has(compact)) return true;
  return RESERVED_USERNAME_SUBSTRINGS.some((sub) => compact.includes(sub));
};

const containsProfanity = (raw: string): boolean => {
  // Check Devanagari before stripping combining marks, which would remove Hindi matras.
  const devanagariClean = raw.normalize('NFKC').replace(ZERO_WIDTH_AND_BIDI, '');
  if (DEVANAGARI_SUBSTRINGS.some((term) => devanagariClean.includes(term))) {
    return true;
  }
  const devanagariWords =
    devanagariClean.match(/(?:(?!\p{N})[\p{Script=Devanagari}\p{M}])+/gu) ?? [];
  if (devanagariWords.some((word) => DEVANAGARI_WHOLE_WORDS.has(word))) {
    return true;
  }

  const normalized = normalizeForRules(raw);
  const words = normalized.split(/[^a-z]+/).filter(Boolean);
  for (const word of words) {
    const collapsed = collapseRuns(word);
    if (WHOLE_WORD_SET.has(word) || WHOLE_WORD_SET.has(collapsed)) {
      return true;
    }
    const hinglish = foldHinglish(word);
    if (HINGLISH_WHOLE_WORDS.has(hinglish)) {
      return true;
    }
  }

  // Catch separator-split slurs (e.g. "l.a.u.d.a", "la uda", "g.a.n.d.u", "c.h.u.c.h.a")
  // using exact word-window matches so cross-word titles like "Cloud Atlas" and
  // "Pikachu Channel" stay allowed. For English WHOLE_WORD_SET, require every token in
  // the window to be a single letter so sentences like "My pen is blue." stay allowed.
  const MAX_SPLIT_TOKENS = 8;
  for (let i = 0; i < words.length; i++) {
    let joined = words[i]!;
    let allSingleChars = joined.length === 1;
    const maxEnd = Math.min(words.length, i + MAX_SPLIT_TOKENS);
    for (let j = i + 1; j < maxEnd; j++) {
      const part = words[j]!;
      joined += part;
      allSingleChars = allSingleChars && part.length === 1;
      if (joined.length < 4) continue;
      if (joined.length > 24) break;
      if (allSingleChars) {
        const collapsed = collapseRuns(joined);
        if (WHOLE_WORD_SET.has(joined) || WHOLE_WORD_SET.has(collapsed)) {
          return true;
        }
      }
      if (HINGLISH_WHOLE_WORDS.has(foldHinglish(joined))) {
        return true;
      }
    }
  }

  let compact = collapseRuns(normalized.replace(/[^a-z]/g, ''));
  for (const allowed of COMPACT_ALLOWLIST) {
    if (compact.includes(allowed)) compact = compact.replaceAll(allowed, '');
  }
  if (COMPACT_TERMS.some((term) => compact.includes(term))) {
    return true;
  }

  let hinglishCompact = foldHinglish(compact);
  for (const allowed of COMPACT_ALLOWLIST) {
    if (hinglishCompact.includes(allowed)) {
      hinglishCompact = hinglishCompact.replaceAll(allowed, '');
    }
  }
  return HINGLISH_COMPACT_TERMS.some((term) => hinglishCompact.includes(term));
};

/** Synchronous local rules check (format for usernames, reserved names, profanity). */
export const checkTextLocally = (
  input: TextModerationInput,
  options?: { checkUsernameFormat?: boolean }
): ModerationResult => {
  const raw = typeof input.value === 'string' ? input.value : '';
  const canonical = canonicalizeText(raw);
  if (!canonical) return { allowed: true };

  if (input.field === 'username') {
    if (options?.checkUsernameFormat !== false && !isValidUsernameFormat(raw.trim())) {
      return {
        allowed: false,
        field: input.field,
        reason: 'format',
        message: blockedMessage(input.field, 'format'),
      };
    }
    if (isReservedUsername(canonical)) {
      return {
        allowed: false,
        field: input.field,
        reason: 'reserved',
        message: blockedMessage(input.field, 'reserved'),
      };
    }
  }

  if (containsProfanity(raw)) {
    return {
      allowed: false,
      field: input.field,
      reason: 'profanity',
      message: blockedMessage(input.field, 'profanity'),
    };
  }

  return { allowed: true };
};

const evaluateOpenAIResult = (
  item: OpenAIModerationItem | undefined,
  mode: ModerationMode
): CachedDecision => {
  if (!item) return { flagged: false };
  const scores = item.category_scores;
  if (!scores) {
    return item.flagged ? { flagged: true, category: 'flagged' } : { flagged: false };
  }

  const limits = THRESHOLDS[mode];
  let worstCategory: string | undefined;
  let worstExcess = -1;

  for (const [category, limit] of Object.entries(limits)) {
    const score = scores[category];
    if (typeof score === 'number' && score >= limit) {
      const excess = score - limit;
      if (excess > worstExcess) {
        worstExcess = excess;
        worstCategory = category;
      }
    }
  }

  if (worstCategory) {
    return { flagged: true, category: worstCategory };
  }
  return { flagged: false };
};

const readCached = async (
  key: string,
  cacheStore: ModerationCache,
  now: number
): Promise<CachedDecision | null> => {
  const mem = getFromMemory(key, now);
  if (mem) return mem;

  const stored = await cacheStore.get<CachedDecision>(key);
  if (stored && typeof stored.flagged === 'boolean') {
    setInMemory(key, stored, now);
    return stored;
  }
  return null;
};

const writeCached = async (
  key: string,
  decision: CachedDecision,
  cacheStore: ModerationCache,
  now: number
): Promise<void> => {
  setInMemory(key, decision, now);
  await cacheStore.set(key, decision, CACHE_TTL_SECONDS);
};

const callOpenAIModeration = async (
  texts: string[],
  apiKey: string,
  fetchFn: typeof fetch,
  timeoutMs: number
): Promise<OpenAIModerationItem[] | null> => {
  try {
    const res = await fetchFn(OPENAI_MODERATION_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: OPENAI_MODERATION_MODEL,
        input: texts.map((text) => ({
          type: 'text',
          text: text.slice(0, MAX_MODERATION_TEXT_LENGTH),
        })),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) {
      console.warn(`OpenAI moderation returned HTTP ${res.status}; failing open.`);
      return null;
    }

    const body = (await res.json()) as OpenAIModerationResponse;
    if (!Array.isArray(body.results) || body.results.length !== texts.length) {
      console.warn('OpenAI moderation returned unexpected response shape; failing open.');
      return null;
    }

    return body.results;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`OpenAI moderation unavailable (${message}); failing open.`);
    return null;
  }
};

/**
 * Checks one or more public text fields using:
 * 1. Local normalization, username format/reserved checks, and profanity list.
 * 2. Cached decisions (in-memory + Redis, keyed by SHA-256 of mode + canonical text).
 * 3. A single batched OpenAI `omni-moderation-latest` call for any cache misses.
 *
 * Fails open if `OPENAI_API_KEY` is unset or OpenAI errors/times out.
 */
export const moderateTexts = async (
  inputs: TextModerationInput[],
  deps?: ModerationDeps & { checkUsernameFormat?: boolean }
): Promise<ModerationResult> => {
  const active = inputs.filter(
    (item) => typeof item.value === 'string' && canonicalizeText(item.value)
  );
  if (active.length === 0) return { allowed: true };

  // Layer 1: fast synchronous checks before touching Redis or OpenAI.
  for (const item of active) {
    const local = checkTextLocally(item, { checkUsernameFormat: deps?.checkUsernameFormat });
    if (!local.allowed) {
      console.info(`[moderation] blocked field="${item.field}" reason="${local.reason}"`);
      return local;
    }
  }

  const apiKey = (deps && 'apiKey' in deps ? deps.apiKey : process.env.OPENAI_API_KEY)?.trim();
  if (!apiKey) return { allowed: true };

  const cacheStore = deps?.cacheStore ?? cache;
  const now = (deps?.now ?? Date.now)();
  const fetchFn = deps?.fetchFn ?? fetch;
  const timeoutMs = deps?.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  // Deduplicate identical (mode, canonical) pairs within the same batch.
  const pendingByKey = new Map<
    string,
    { key: string; mode: ModerationMode; text: string; item: TextModerationInput }
  >();

  for (const item of active) {
    const mode = item.mode ?? DEFAULT_MODES[item.field];
    const canonical = canonicalizeText(item.value);
    const key = cacheKeyFor(mode, canonical);
    if (pendingByKey.has(key)) continue;

    const cached = await readCached(key, cacheStore, now);
    if (cached) {
      if (cached.flagged) {
        console.info(
          `[moderation] blocked field="${item.field}" reason="openai" category="${cached.category ?? 'flagged'}" cached=true`
        );
        return {
          allowed: false,
          field: item.field,
          reason: 'openai',
          message: blockedMessage(item.field, 'openai'),
        };
      }
      continue;
    }

    pendingByKey.set(key, { key, mode, text: item.value.trim(), item });
  }

  const misses = [...pendingByKey.values()];
  if (misses.length === 0) {
    return { allowed: true };
  }

  const results = await callOpenAIModeration(
    misses.map((entry) => entry.text),
    apiKey,
    fetchFn,
    timeoutMs
  );
  if (!results) return { allowed: true };

  let firstBlocked: ModerationResult | null = null;
  for (let i = 0; i < misses.length; i++) {
    const entry = misses[i]!;
    const decision = evaluateOpenAIResult(results[i], entry.mode);
    await writeCached(entry.key, decision, cacheStore, now);
    if (decision.flagged && !firstBlocked) {
      console.info(
        `[moderation] blocked field="${entry.item.field}" reason="openai" category="${decision.category ?? 'flagged'}" cached=false`
      );
      firstBlocked = {
        allowed: false,
        field: entry.item.field,
        reason: 'openai',
        message: blockedMessage(entry.item.field, 'openai'),
      };
    }
  }

  return firstBlocked ?? { allowed: true };
};

export const moderateText = async (
  input: TextModerationInput,
  deps?: ModerationDeps & { checkUsernameFormat?: boolean }
): Promise<ModerationResult> => moderateTexts([input], deps);
