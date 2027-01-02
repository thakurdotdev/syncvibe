import { GUIDES } from './guides.js';
export const SITE_URL = 'https://syncvibe.thakur.dev';
export const SITE_NAME = 'SyncVibe';
export const SITE_TAGLINE = 'Listen to music together, in sync';
export const DEFAULT_TITLE = 'SyncVibe — Listen to music together, in sync';
export const DEFAULT_DESCRIPTION =
  'Listen to music together online with SyncVibe. Start a free room, invite a friend by code or QR, and share a queue with synced playback on the web and Android.';

export const AUTHOR = {
  name: 'Pankaj Thakur',
  url: 'https://thakur.dev',
  email: 'info@thakur.dev',
  xUrl: 'https://x.com/thakurdotdev',
  xHandle: '@thakurdotdev',
  githubUrl: 'https://github.com/thakurdotdev',
};

export const ANDROID_PACKAGE = 'com.thakurdotdev.syncvibe';
export const ANDROID_MIN_VERSION = 'Android 8.0+';
export const LOGO_IMAGE = `${SITE_URL}/android-chrome-512x512.png`;
export const OG_IMAGE = {
  url: `${SITE_URL}/landing/room-web-dark.webp`,
  width: 1913,
  height: 1015,
  type: 'image/webp',
  alt: 'A live SyncVibe room on the web showing the synced player, shared queue, reactions, and room chat',
};
export const MOBILE_SCREENSHOT_URL = `${SITE_URL}/landing/room-dark.webp`;
export const LAST_UPDATED = '2026-12-19';
export const LEGAL_UPDATED = 'February 15, 2026';

export const HOW_IT_WORKS_STEPS = [
  {
    title: 'Start a room',
    description:
      'Give it a name and pick a song, or turn the song you are already playing into a room.',
  },
  {
    title: 'Bring your friends',
    description:
      'Invite friends who are online, send the room code, or let them scan it. A browser is enough to join.',
  },
  {
    title: 'Listen together',
    description:
      'Every player follows the room. Pause, skip or add the next song, and react when the chorus hits.',
  },
];

export const FEATURE_LIST = [
  'Real-time synced music playback across web browsers and Android with automatic drift correction',
  'Shared room queue with drag-and-drop reordering and Autoplay',
  'Join rooms by invite, shareable room code, or QR code scan',
  'Host and co-host roles to manage room playback and listeners',
  'Live emoji reactions and Pro room chat with GIFs and sound clips',
  'Direct messages and browser-based video calls between friends',
  'Solo music streaming with trending songs, charts, new albums, playlists, and cross-device history',
  'Android background playback, notification controls, invite alerts, and Play here device handoff',
];

export const PLANS_DATA = [
  {
    code: 'FREE',
    name: 'Free',
    priceInr: 0,
    priceLabel: '₹0',
    periodLabel: 'forever',
    description: 'Get started with synced music rooms, solo streaming, and playlists.',
    features: [
      'Rooms with 2 listeners',
      '3 songs in the room queue',
      'Synced playback and reactions',
      'Music streaming and playlists',
    ],
  },
  {
    code: 'PRO',
    name: 'Pro',
    priceLabel: 'See current pricing',
    periodLabel: 'for one year',
    description: 'Bigger rooms, larger queues, and room chat with GIFs and sound clips.',
    features: [
      'Rooms with up to 10 listeners',
      'Up to 50 songs in the room queue',
      'Room chat, GIFs and sound clips',
      'Pro badge and priority support',
    ],
  },
];

export const FAQS = [
  {
    question: 'What is SyncVibe?',
    answer:
      'SyncVibe is a music listening app for the web and Android that lets friends listen to the same song at the same second in a shared room. It also includes solo music streaming, playlists, listening history, direct messages, and web video calls. Built by Pankaj Thakur, it is hosted at syncvibe.thakur.dev.',
  },
  {
    question: 'How can I listen to music together online with a friend?',
    answer:
      'Start a free SyncVibe room, choose a song and share the room code or QR code. Your friend can join from a browser or the Android app. Both devices follow the same playback position and shared queue.',
  },
  {
    question: 'Do my friends need the app or a Pro plan?',
    answer:
      'No. They can join from a browser or the Android app, on any plan. Room limits come from the plan of the person who created the room.',
  },
  {
    question: 'Is there an iPhone app?',
    answer: 'Not yet. On an iPhone, open SyncVibe in your browser to listen and join rooms.',
  },
  {
    question: 'What does Pro add?',
    answer:
      'Rooms with up to 10 listeners and 50 queued songs, room chat with GIFs and sound clips, a Pro badge, and priority support. See Plans for current annual pricing.',
  },
  {
    question: 'Can I use SyncVibe on my own?',
    answer:
      'Yes. Stream music, build playlists, and pick up from your history without ever opening a room.',
  },
];

export const PUBLIC_INDEXABLE_PATHS = [
  ...GUIDES.map((g) => g.path),
  '/',
  '/plans',
  '/download',
  '/releases',
  '/about',
  '/privacy-policy',
  '/terms-of-services',
  '/refund-policy',
];

export const ROUTE_SEO = {
  ...Object.fromEntries(
    GUIDES.map((g) => [
      g.path,
      {
        title: g.title + ' — SyncVibe',
        description: g.description,
        keywords: g.keywords,
        robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
        canonical: SITE_URL + g.path,
        ogType: 'article',
        sitemap: { priority: '0.8', changefreq: 'monthly', lastmod: '2026-12-26' },
        breadcrumb: g.label,
      },
    ])
  ),

  '/': {
    keywords:
      'SyncVibe, listen to music together online, synced music rooms, shared music queue, listen with friends, web and Android music app',
    title: DEFAULT_TITLE,
    description: DEFAULT_DESCRIPTION,
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    canonical: `${SITE_URL}/`,
    ogType: 'website',
    sitemap: { priority: '1.0', changefreq: 'weekly', lastmod: '2026-12-26' },
    breadcrumb: null,
  },
  '/plans': {
    keywords: 'SyncVibe pricing, free listening rooms, SyncVibe Pro, room limits',
    title: 'Plans & Pricing — SyncVibe Free vs Pro',
    description:
      'Compare SyncVibe Free (₹0 forever, 2 listeners, 3 queued songs) and SyncVibe Pro (annual, up to 10 listeners, 50 queued songs, room chat, GIFs, and sound clips).',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    canonical: `${SITE_URL}/plans`,
    ogType: 'website',
    sitemap: { priority: '0.9', changefreq: 'monthly', lastmod: LAST_UPDATED },
    breadcrumb: 'Plans & Pricing',
  },
  '/download': {
    keywords:
      'SyncVibe Android APK, download SyncVibe, Android music sync app, background playback',
    title: 'Download SyncVibe for Android (APK) — Web & Mobile',
    description:
      'Download the signed universal SyncVibe Android APK (Android 8.0+) with background playback, notification controls, and invite alerts. On iPhone, listen in your browser.',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    canonical: `${SITE_URL}/download`,
    ogType: 'website',
    sitemap: { priority: '0.9', changefreq: 'weekly', lastmod: LAST_UPDATED },
    breadcrumb: 'Download for Android',
  },
  '/releases': {
    keywords: 'SyncVibe release notes, Android APK versions, APK checksums',
    title: 'Release Notes & APK History — SyncVibe',
    description:
      'Browse SyncVibe for Android release notes, past versions, file sizes, and SHA-256 checksums for every signed release APK.',
    robots: 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    canonical: `${SITE_URL}/releases`,
    ogType: 'website',
    sitemap: { priority: '0.7', changefreq: 'weekly', lastmod: LAST_UPDATED },
    breadcrumb: 'Releases',
  },
  '/about': {
    title: 'About SyncVibe — Pankaj Thakur',
    description:
      'Meet Pankaj Thakur, the developer behind SyncVibe, and learn why he built shared listening rooms for web and Android.',
    robots: 'index, follow',
    canonical: SITE_URL + '/about',
    ogType: 'website',
    sitemap: { priority: '0.6', changefreq: 'monthly', lastmod: '2026-12-31' },
    breadcrumb: 'About SyncVibe',
  },
  '/privacy-policy': {
    keywords: 'SyncVibe privacy policy, listening history, personal data',
    title: 'Privacy Policy — SyncVibe',
    description:
      'Learn how SyncVibe collects, uses, and protects your account information, listening usage data, and Razorpay payment details.',
    robots: 'index, follow',
    canonical: `${SITE_URL}/privacy-policy`,
    ogType: 'article',
    sitemap: { priority: '0.4', changefreq: 'yearly', lastmod: '2026-02-15' },
    breadcrumb: 'Privacy Policy',
  },
  '/terms-of-services': {
    keywords: 'SyncVibe terms of service, account terms',
    title: 'Terms of Service — SyncVibe',
    description:
      'Read the SyncVibe Terms of Service covering account responsibilities, acceptable use, PRO subscriptions, and governing law.',
    robots: 'index, follow',
    canonical: `${SITE_URL}/terms-of-services`,
    ogType: 'article',
    sitemap: { priority: '0.4', changefreq: 'yearly', lastmod: '2026-02-15' },
    breadcrumb: 'Terms of Service',
  },
  '/refund-policy': {
    keywords: 'SyncVibe refund policy, duplicate payments',
    title: 'Refund & Cancellation Policy — SyncVibe',
    description:
      'SyncVibe PRO is a one-time, non-refundable yearly purchase with no auto-renewal. Read how duplicate charges and failed transactions are handled.',
    robots: 'index, follow',
    canonical: `${SITE_URL}/refund-policy`,
    ogType: 'article',
    sitemap: { priority: '0.4', changefreq: 'yearly', lastmod: '2026-02-15' },
    breadcrumb: 'Refund Policy',
  },
  '/login': {
    title: 'Sign in — SyncVibe',
    description: 'Sign in to SyncVibe to listen to music together with friends.',
    robots: 'noindex, follow',
    canonical: `${SITE_URL}/login`,
    ogType: 'website',
  },
  '/register': {
    title: 'Create a free account — SyncVibe',
    description: 'Create your free SyncVibe account and start listening in sync with friends.',
    robots: 'noindex, follow',
    canonical: `${SITE_URL}/register`,
    ogType: 'website',
  },
  '/verify': {
    title: 'Verify your account — SyncVibe',
    description: 'Verify your email address to start using SyncVibe.',
    robots: 'noindex, nofollow',
    canonical: `${SITE_URL}/verify`,
    ogType: 'website',
  },
  '/forgot-password': {
    title: 'Forgot password — SyncVibe',
    description: 'Reset your SyncVibe account password.',
    robots: 'noindex, nofollow',
    canonical: `${SITE_URL}/forgot-password`,
    ogType: 'website',
  },
  '/reset-password': {
    title: 'Reset password — SyncVibe',
    description: 'Set a new password for your SyncVibe account.',
    robots: 'noindex, nofollow',
    canonical: `${SITE_URL}/reset-password`,
    ogType: 'website',
  },
};

export const PRIVATE_ROUTE_PREFIXES = [
  '/home',
  '/rooms',
  '/messages',
  '/library',
  '/history',
  '/liked',
  '/recap',
  '/blend',
  '/playlist',
  '/album',
  '/artist',
  '/profile',
  '/u/',
  '/languages',
  '/billing',
  '/admin',
  '/music',
  '/chat',
  '/payments',
  '/user/',
  '/feed',
  '/post',
  '/my/',
  '/stories',
];

export function isPrivatePath(pathname) {
  const normalized = pathname || '/';
  return PRIVATE_ROUTE_PREFIXES.some(
    (prefix) =>
      normalized === prefix || normalized.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`)
  );
}

export function normalizePathname(pathname) {
  if (!pathname || pathname === '/') return '/';
  return pathname.replace(/\/+$/, '') || '/';
}

export function getRouteSeo(pathname) {
  const normalized = normalizePathname(pathname);
  if (ROUTE_SEO[normalized]) {
    return { ...ROUTE_SEO[normalized], pathname: normalized, isKnownPublic: true };
  }
  if (isPrivatePath(normalized)) {
    return {
      title: SITE_NAME,
      description: DEFAULT_DESCRIPTION,
      robots: 'noindex, nofollow',
      canonical: `${SITE_URL}${normalized}`,
      ogType: 'website',
      pathname: normalized,
      isPrivate: true,
    };
  }
  return {
    title: `Page not found — ${SITE_NAME}`,
    description: DEFAULT_DESCRIPTION,
    robots: 'noindex, nofollow',
    canonical: `${SITE_URL}${normalized}`,
    ogType: 'website',
    pathname: normalized,
    isNotFound: true,
  };
}

function buildOrganizationNode() {
  return {
    '@type': 'Organization',
    '@id': `${SITE_URL}/#organization`,
    name: SITE_NAME,
    url: `${SITE_URL}/`,
    logo: {
      '@type': 'ImageObject',
      url: LOGO_IMAGE,
      width: 512,
      height: 512,
    },
    founder: {
      '@type': 'Person',
      '@id': `${AUTHOR.url}/#person`,
      name: AUTHOR.name,
      url: AUTHOR.url,
      sameAs: [AUTHOR.xUrl, AUTHOR.githubUrl],
    },
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer support',
      email: AUTHOR.email,
      url: `${SITE_URL}/privacy-policy`,
    },
  };
}

function buildWebSiteNode() {
  return {
    '@type': 'WebSite',
    '@id': `${SITE_URL}/#website`,
    name: SITE_NAME,
    alternateName: ['SyncVibe Music', 'SyncVibe Listen Together'],
    url: `${SITE_URL}/`,
    description: DEFAULT_DESCRIPTION,
    inLanguage: 'en',
    publisher: { '@id': `${SITE_URL}/#organization` },
    creator: { '@id': `${AUTHOR.url}/#person` },
  };
}

function buildSoftwareAppNode() {
  return {
    '@type': 'SoftwareApplication',
    '@id': `${SITE_URL}/#app`,
    name: SITE_NAME,
    url: `${SITE_URL}/`,
    identifier: ANDROID_PACKAGE,
    installUrl: `${SITE_URL}/download`,
    applicationCategory: 'MultimediaApplication',
    applicationSubCategory: 'Social Music Streaming',
    operatingSystem: `Web Browser, ${ANDROID_MIN_VERSION}`,
    description: DEFAULT_DESCRIPTION,
    featureList: FEATURE_LIST,
    screenshot: [OG_IMAGE.url, MOBILE_SCREENSHOT_URL],
    author: { '@id': `${AUTHOR.url}/#person` },
    publisher: { '@id': `${SITE_URL}/#organization` },
    offers: PLANS_DATA.filter((plan) => plan.priceInr != null).map((plan) => ({
      '@type': 'Offer',
      name: `${SITE_NAME} ${plan.name}`,
      price: String(plan.priceInr),
      priceCurrency: 'INR',
      description: plan.description,
      url: `${SITE_URL}/plans`,
      ...(plan.priceInr > 0
        ? {
            priceSpecification: {
              '@type': 'UnitPriceSpecification',
              price: String(plan.priceInr),
              priceCurrency: 'INR',
              unitText: 'YEAR',
            },
          }
        : {}),
    })),
  };
}

function buildBreadcrumbNode(pathname, label) {
  return {
    '@type': 'BreadcrumbList',
    '@id': `${SITE_URL}${pathname}#breadcrumb`,
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: SITE_NAME,
        item: `${SITE_URL}/`,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: label,
        item: `${SITE_URL}${pathname}`,
      },
    ],
  };
}

export function buildStructuredData(pathname) {
  const normalized = normalizePathname(pathname);
  const seo = ROUTE_SEO[normalized];
  if (!seo || !seo.sitemap) return null;

  const graph = [
    buildOrganizationNode(),
    buildWebSiteNode(),
    {
      '@type': 'WebPage',
      '@id': `${seo.canonical}#webpage`,
      url: seo.canonical,
      name: seo.title,
      description: seo.description,
      keywords: seo.keywords,
      inLanguage: 'en',
      isPartOf: { '@id': `${SITE_URL}/#website` },
      ...((normalized === '/' || normalized === '/download') && {
        mainEntity: { '@id': `${SITE_URL}/#app` },
      }),
      about: { '@id': `${SITE_URL}/#app` },
      ...(seo.breadcrumb ? { breadcrumb: { '@id': `${seo.canonical}#breadcrumb` } } : {}),
    },
  ];

  if (seo.breadcrumb) {
    graph.push(buildBreadcrumbNode(normalized, seo.breadcrumb));
  }

  if (
    normalized === '/' ||
    normalized === '/releases' ||
    normalized === '/plans' ||
    normalized === '/download'
  ) {
    graph.push(buildSoftwareAppNode());
  }

  if (normalized === '/') {
    graph.push(
      {
        '@type': 'HowTo',
        '@id': `${SITE_URL}/#howto`,
        name: 'How to listen to music together on SyncVibe',
        description:
          'Start a SyncVibe music room, invite your friends, and listen to the same song at the same second.',
        step: HOW_IT_WORKS_STEPS.map((step, index) => ({
          '@type': 'HowToStep',
          position: index + 1,
          name: step.title,
          text: step.description,
        })),
      },
      {
        '@type': 'FAQPage',
        '@id': `${SITE_URL}/#faq`,
        mainEntity: FAQS.map(({ question, answer }) => ({
          '@type': 'Question',
          name: question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: answer,
          },
        })),
      }
    );
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
