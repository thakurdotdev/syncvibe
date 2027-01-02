import { GUIDES } from './src/seo/guides.js';
import fs from 'node:fs';
import path from 'node:path';
import {
  ANDROID_MIN_VERSION,
  AUTHOR,
  FAQS,
  FEATURE_LIST,
  HOW_IT_WORKS_STEPS,
  LEGAL_UPDATED,
  OG_IMAGE,
  PLANS_DATA,
  PUBLIC_INDEXABLE_PATHS,
  ROUTE_SEO,
  SITE_NAME,
  buildStructuredData,
} from './src/seo/siteMeta.js';

const escapeHtml = (value = '') =>
  String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const escapeJsonLd = (obj) => JSON.stringify(obj).replaceAll('<', '\\u003c');

function renderHeader() {
  return `
    <header class="border-b border-border bg-background/95">
      <div class="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 sm:px-6">
        <a href="/" class="font-display text-lg font-bold text-foreground">${escapeHtml(SITE_NAME)}</a>
        <nav aria-label="Main" class="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
          <a href="/#how-it-works">How it works</a>
          <a href="/#features">Features</a>
          <a href="/download">Android</a>
          <a href="/plans">Pricing</a>
          <a href="/#faq">FAQ</a>
          <a href="/login">Sign in</a>
          <a href="/register">Get started</a>
        </nav>
      </div>
    </header>`;
}

function renderFooter() {
  return `
    <footer class="border-t border-border bg-background text-sm text-muted-foreground">
      <div class="mx-auto max-w-7xl px-4 py-12 sm:px-6">
        <p class="font-semibold text-foreground">${escapeHtml(SITE_NAME)}</p>
        <p class="mt-2 max-w-md">Listen to the same song at the same second with your friends, on the web and Android.</p>
        <nav aria-label="Footer" class="mt-6 flex flex-wrap gap-x-6 gap-y-2">
          <a href="/">Home</a>
${GUIDES.map((g) => `<a href="${g.path}">${escapeHtml(g.label)}</a>`).join('')}
          <a href="/download">Android app</a>
          <a href="/releases">Release notes</a>
          <a href="/plans">Plans</a>
          <a href="/privacy-policy">Privacy Policy</a>
          <a href="/terms-of-services">Terms of Service</a>
          <a href="/refund-policy">Refund Policy</a>
        </nav>
        <p class="mt-6 text-xs">Built by <a href="${escapeHtml(AUTHOR.url)}">${escapeHtml(AUTHOR.name)}</a> · <a href="${escapeHtml(AUTHOR.githubUrl)}">GitHub</a> · <a href="${escapeHtml(AUTHOR.xUrl)}">X</a></p>
      </div>
    </footer>`;
}

function renderHomeBody() {
  const steps = HOW_IT_WORKS_STEPS.map(
    (s, i) => `
      <li>
        <h3>${i + 1}. ${escapeHtml(s.title)}</h3>
        <p>${escapeHtml(s.description)}</p>
      </li>`
  ).join('');

  const features = FEATURE_LIST.map((f) => `<li>${escapeHtml(f)}</li>`).join('');

  const plans = PLANS_DATA.map(
    (p) => `
      <article class="rounded-2xl border border-border p-6">
        <h3>${escapeHtml(p.name)} — ${escapeHtml(p.priceLabel)} ${escapeHtml(p.periodLabel)}</h3>
        <p>${escapeHtml(p.description)}</p>
        <ul>${p.features.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul>
      </article>`
  ).join('');

  const faqs = FAQS.map(
    (f) => `
      <details open>
        <summary>${escapeHtml(f.question)}</summary>
        <p>${escapeHtml(f.answer)}</p>
      </details>`
  ).join('');

  return `
    ${renderHeader()}
    <main class="mx-auto max-w-7xl space-y-16 px-4 py-16 sm:px-6">
      <section>
        <h1 class="font-display text-5xl font-bold tracking-tight">Listen to music together with SyncVibe</h1>
        <p class="mt-4 max-w-2xl text-lg text-muted-foreground">Start a free room on the web or Android and invite friends with a code or QR link. Everyone hears the same song in sync and can add songs to the shared queue.</p>
        <p class="mt-6 flex flex-wrap gap-4"><a href="/register">Create free account</a> · <a href="/download">Get the Android app</a></p>
      </section>
      <section id="how-it-works">
        <h2>Three steps to the same song.</h2>
        <ol>${steps}</ol>
      </section>
      <section id="features">
        <h2>Everything a room needs.</h2>
        <ul>${features}</ul>
      </section>
      <section id="android">
        <h2>One room on every screen you own.</h2>
        <p>Open a SyncVibe room in a browser on your laptop, and take it with you on Android (${escapeHtml(ANDROID_MIN_VERSION)}). On an iPhone, join from the browser.</p>
        <p><a href="/download">Download SyncVibe for Android</a></p>
      </section>
      <section id="pricing">
        <h2>Free to listen together.</h2>
        <p>Pro is for bigger rooms. Limits follow the person who creates the room, so friends can join on any plan.</p>
        <div class="grid gap-4 sm:grid-cols-2">${plans}</div>
        <p class="mt-4"><a href="/plans">Compare plans &amp; upgrade to Pro</a></p>
      </section>
      <section id="faq">
        <h2>Questions, answered.</h2>
        ${faqs}
      </section>
      <section>
        <h2>Pick a song. Call your friends.</h2>
        <p><a href="/register">Create free account</a> · <a href="/download">Download for Android</a></p>
      </section>
    </main>
    ${renderFooter()}`;
}

function renderPlansBody() {
  const rows = PLANS_DATA.map(
    (p) => `
      <article class="rounded-2xl border border-border p-6">
        <h2>${escapeHtml(p.name)} — ${escapeHtml(p.priceLabel)}${p.code === 'PRO' ? ' for one year' : ' forever'}</h2>
        <p>${escapeHtml(p.description)}</p>
        <ul>${p.features.map((f) => `<li>${escapeHtml(f)}</li>`).join('')}</ul>
      </article>`
  ).join('');

  return `
    ${renderHeader()}
    <main class="mx-auto max-w-5xl space-y-10 px-4 py-16 sm:px-6">
      <h1>Choose Your Plan — SyncVibe Free vs Pro</h1>
      <p class="text-muted-foreground">Unlock bigger music rooms, larger queues, and real-time room chat with SyncVibe Pro. Room limits follow the room creator, so friends can join on any plan.</p>
      <div class="grid gap-6 md:grid-cols-2">${rows}</div>
      <p class="text-sm text-muted-foreground">Payments are processed securely via Razorpay. SyncVibe Pro is a one-time yearly purchase with no auto-renewal. All purchases are final and non-refundable.</p>
      <p><a href="/refund-policy">Refund Policy</a> · <a href="/terms-of-services">Terms of Service</a> · <a href="/privacy-policy">Privacy Policy</a></p>
    </main>
    ${renderFooter()}`;
}

function renderDownloadBody(isReleases) {
  return `
    ${renderHeader()}
    <main class="mx-auto max-w-4xl space-y-10 px-4 py-16 sm:px-6">
      <h1>${isReleases ? 'SyncVibe Release Notes &amp; APK History' : 'Download SyncVibe for Android'}</h1>
      <p class="text-muted-foreground">${
        isReleases
          ? 'Browse SyncVibe for Android release notes, past versions, file sizes, and SHA-256 checksums for every signed release APK.'
          : `Get the signed universal SyncVibe APK for ${escapeHtml(ANDROID_MIN_VERSION)}. Keep rooms playing with the screen off, control playback from notifications, receive invite alerts, and move playback between devices with Play here.`
      }</p>
      <section>
        <h2>Platform &amp; Compatibility</h2>
        <dl>
          <dt>Architecture</dt><dd>Universal APK</dd>
          <dt>Compatibility</dt><dd>Android 8.0 and higher</dd>
          <dt>Package Verification</dt><dd>Signed Release Build with SHA-256 checksum</dd>
          <dt>iPhone / Desktop</dt><dd>No native iOS app yet — open syncvibe.thakur.dev in any modern browser.</dd>
        </dl>
      </section>
      <section>
        <h2>How to install the APK on Android</h2>
        <ol>
          <li>Download the latest signed APK from this page.</li>
          <li>When prompted, allow your browser to install apps from this source.</li>
          <li>Open SyncVibe, sign in to your account, and start listening in sync.</li>
        </ol>
      </section>
      <p><a href="/plans">View Free &amp; Pro plans</a> · <a href="/">Back to SyncVibe home</a></p>
    </main>
    ${renderFooter()}`;
}

function renderLegalBody({ title, sections }) {
  return `
    ${renderHeader()}
    <main class="mx-auto max-w-4xl space-y-8 px-4 py-16 sm:px-6">
      <h1>${escapeHtml(title)}</h1>
      <p class="text-muted-foreground">Last Updated: ${escapeHtml(LEGAL_UPDATED)}</p>
      ${sections.map(([h, p]) => `<section><h2>${escapeHtml(h)}</h2><p>${escapeHtml(p)}</p></section>`).join('')}
      <p>Questions? Contact <a href="mailto:${escapeHtml(AUTHOR.email)}">${escapeHtml(AUTHOR.email)}</a>.</p>
    </main>
    ${renderFooter()}`;
}

function renderFallbackBody(pathname) {
  const guide = GUIDES.find((g) => g.path === pathname);
  if (guide)
    return `${renderHeader()}<main class="mx-auto max-w-4xl space-y-8 px-4 py-16">
<h1>${escapeHtml(guide.title)}</h1><p>${escapeHtml(guide.description)}</p>
<p><a href="/register">Create free account</a> · <a href="/download">Get the Android app</a></p>
<h2>${escapeHtml(guide.heading)}</h2>
<ol>${guide.steps.map(([title, body]) => `<li><h3>${escapeHtml(title)}</h3><p>${escapeHtml(body)}</p></li>`).join('')}</ol>
<h2>${escapeHtml(guide.question)}</h2><p>${escapeHtml(guide.answer)}</p>
</main>${renderFooter()}`;
  switch (pathname) {
    case '/':
      return renderHomeBody();
    case '/plans':
      return renderPlansBody();
    case '/download':
      return renderDownloadBody(false);
    case '/releases':
      return renderDownloadBody(true);
    case '/about':
      return '<main><h1>About SyncVibe</h1><p>I’m <a href="https://thakur.dev">Pankaj Thakur</a>. I built SyncVibe so friends can listen to music together on web and Android.</p></main>';
    case '/privacy-policy':
      return renderLegalBody({
        title: 'Privacy Policy',
        sections: [
          [
            'Information We Collect',
            'SyncVibe collects personal information you provide during registration (name, email address), usage data (pages visited, features used, music listening history), and transaction details processed securely through Razorpay. Card details are never stored by SyncVibe.',
          ],
          [
            'How We Use Information',
            'Information is used to provide and maintain SyncVibe, improve features, process subscriptions, personalize music recommendations, and send support or update communications.',
          ],
          [
            'Data Sharing & Rights',
            'SyncVibe does not sell, trade, or rent personal information. Users may access, update, or delete their personal information and opt out of marketing communications.',
          ],
        ],
      });
    case '/terms-of-services':
      return renderLegalBody({
        title: 'Terms of Service',
        sections: [
          [
            'Acceptance & Eligibility',
            'By accessing SyncVibe you agree to these Terms of Service. Users must be at least 13 years old.',
          ],
          [
            'Payments & Subscriptions',
            'SyncVibe offers a paid PRO plan processed securely through Razorpay. All purchases are final and non-refundable.',
          ],
          ['Governing Law', 'These terms are governed by the laws of India.'],
        ],
      });
    case '/refund-policy':
      return renderLegalBody({
        title: 'Refund & Cancellation Policy',
        sections: [
          [
            'No Refunds',
            'All purchases on SyncVibe, including PRO plan subscriptions, are final and non-refundable once processed.',
          ],
          [
            'No Auto-Renewal',
            'SyncVibe PRO is a one-time yearly purchase and does not auto-renew. There is no recurring subscription to cancel.',
          ],
          [
            'Duplicate & Failed Transactions',
            'Duplicate charges reported within 7 days are investigated and refunded for the duplicate charge only. Debited failed transactions are resolved within 5–7 business days.',
          ],
        ],
      });
    default: {
      const seo = ROUTE_SEO[pathname];
      return `
        <main class="mx-auto max-w-md px-4 py-20 text-center">
          <h1>${escapeHtml(seo?.title || SITE_NAME)}</h1>
          <p class="mt-2 text-muted-foreground">${escapeHtml(seo?.description || '')}</p>
        </main>`;
    }
  }
}

function buildHeadTags(pathname, seo) {
  const jsonLd = buildStructuredData(pathname);
  const tags = [
    ...(seo.keywords ? [`<meta name="keywords" content="${escapeHtml(seo.keywords)}" />`] : []),
    `<title>${escapeHtml(seo.title)}</title>`,
    `<meta name="description" content="${escapeHtml(seo.description)}" />`,
    `<meta name="robots" content="${escapeHtml(seo.robots)}" />`,
    `<link rel="canonical" href="${escapeHtml(seo.canonical)}" />`,
    `<meta property="og:site_name" content="${escapeHtml(SITE_NAME)}" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta property="og:title" content="${escapeHtml(seo.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(seo.description)}" />`,
    `<meta property="og:url" content="${escapeHtml(seo.canonical)}" />`,
    `<meta property="og:type" content="${escapeHtml(seo.ogType)}" />`,
    `<meta property="og:image" content="${escapeHtml(OG_IMAGE.url)}" />`,
    `<meta property="og:image:type" content="${escapeHtml(OG_IMAGE.type)}" />`,
    `<meta property="og:image:width" content="${OG_IMAGE.width}" />`,
    `<meta property="og:image:height" content="${OG_IMAGE.height}" />`,
    `<meta property="og:image:alt" content="${escapeHtml(OG_IMAGE.alt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:site" content="${escapeHtml(AUTHOR.xHandle)}" />`,
    `<meta name="twitter:creator" content="${escapeHtml(AUTHOR.xHandle)}" />`,
    `<meta name="twitter:title" content="${escapeHtml(seo.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(seo.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(OG_IMAGE.url)}" />`,
    `<meta name="twitter:image:alt" content="${escapeHtml(OG_IMAGE.alt)}" />`,
  ];

  if (jsonLd) {
    tags.push(
      `<script id="syncvibe-jsonld" type="application/ld+json">${escapeJsonLd(jsonLd)}</script>`
    );
  }

  return tags.join('\n    ');
}

function buildSitemapXml() {
  const entries = PUBLIC_INDEXABLE_PATHS.map((routePath) => {
    const seo = ROUTE_SEO[routePath];
    const { lastmod, changefreq, priority } = seo.sitemap;
    return `  <url>
    <loc>${escapeHtml(seo.canonical)}</loc>
    <lastmod>${escapeHtml(lastmod)}</lastmod>
    <changefreq>${escapeHtml(changefreq)}</changefreq>
    <priority>${escapeHtml(priority)}</priority>
  </url>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>
`;
}

function applyRouteToTemplate(template, pathname, seo) {
  const withHead = template.replace(
    /<!-- SEO_START -->[\s\S]*?<!-- SEO_END -->/,
    `<!-- SEO_START -->\n    ${buildHeadTags(pathname, seo)}\n    <!-- SEO_END -->`
  );
  return withHead.replace(
    '<div id="root"></div>',
    `<div id="root"><div class="startup" role="status">SyncVibe</div><div class="static-page">${renderFallbackBody(pathname)}</div></div>`
  );
}

export default function syncvibeSeoPlugin() {
  let outDir = 'dist';

  return {
    name: 'syncvibe-seo-prerender',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const indexPath = path.join(outDir, 'index.html');
      if (!fs.existsSync(indexPath)) return;

      const template = fs.readFileSync(indexPath, 'utf8');

      for (const [routePath, seo] of Object.entries(ROUTE_SEO)) {
        const html = applyRouteToTemplate(template, routePath, seo);
        const targetPath =
          routePath === '/'
            ? indexPath
            : path.join(outDir, routePath.replace(/^\/+/, ''), 'index.html');
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, html, 'utf8');
      }

      fs.writeFileSync(path.join(outDir, 'sitemap.xml'), buildSitemapXml(), 'utf8');
    },
  };
}
