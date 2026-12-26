import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { AUTHOR, OG_IMAGE, SITE_NAME, buildStructuredData, getRouteSeo } from '@/seo/siteMeta';

function upsertMeta(selector, attributes, content) {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = document.createElement('meta');
    Object.entries(attributes).forEach(([key, value]) => el.setAttribute(key, value));
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(rel, href) {
  let el = document.head.querySelector(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function updateJsonLd(data) {
  const id = 'syncvibe-jsonld';
  const existing = document.getElementById(id);
  if (!data) {
    existing?.remove();
    return;
  }
  const script = existing || document.createElement('script');
  script.id = id;
  script.type = 'application/ld+json';
  script.textContent = JSON.stringify(data);
  if (!existing) {
    document.head.appendChild(script);
  }
}

export default function SeoManager() {
  const { pathname } = useLocation();

  useEffect(() => {
    const seo = getRouteSeo(pathname);

    if (seo.keywords) upsertMeta('meta[name="keywords"]', { name: 'keywords' }, seo.keywords);
    else document.head.querySelector('meta[name="keywords"]')?.remove();

    if (!seo.isPrivate) {
      document.title = seo.title;
    }

    upsertMeta('meta[name="description"]', { name: 'description' }, seo.description);
    upsertMeta('meta[name="robots"]', { name: 'robots' }, seo.robots);
    upsertLink('canonical', seo.canonical);

    upsertMeta('meta[property="og:site_name"]', { property: 'og:site_name' }, SITE_NAME);
    upsertMeta('meta[property="og:title"]', { property: 'og:title' }, seo.title);
    upsertMeta('meta[property="og:description"]', { property: 'og:description' }, seo.description);
    upsertMeta('meta[property="og:url"]', { property: 'og:url' }, seo.canonical);
    upsertMeta('meta[property="og:type"]', { property: 'og:type' }, seo.ogType);
    upsertMeta('meta[property="og:image"]', { property: 'og:image' }, OG_IMAGE.url);
    upsertMeta('meta[property="og:image:alt"]', { property: 'og:image:alt' }, OG_IMAGE.alt);

    upsertMeta('meta[name="twitter:card"]', { name: 'twitter:card' }, 'summary_large_image');
    upsertMeta('meta[name="twitter:site"]', { name: 'twitter:site' }, AUTHOR.xHandle);
    upsertMeta('meta[name="twitter:creator"]', { name: 'twitter:creator' }, AUTHOR.xHandle);
    upsertMeta('meta[name="twitter:title"]', { name: 'twitter:title' }, seo.title);
    upsertMeta(
      'meta[name="twitter:description"]',
      { name: 'twitter:description' },
      seo.description
    );
    upsertMeta('meta[name="twitter:image"]', { name: 'twitter:image' }, OG_IMAGE.url);
    upsertMeta('meta[name="twitter:image:alt"]', { name: 'twitter:image:alt' }, OG_IMAGE.alt);

    updateJsonLd(buildStructuredData(seo.pathname));
  }, [pathname]);

  return null;
}
