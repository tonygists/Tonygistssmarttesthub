import { getPublicSeoForLocation, CANONICAL_SITE_ORIGIN } from './seo';

export const CANONICAL_SEO_URLS = [
  `${CANONICAL_SITE_ORIGIN}/`,
  `${CANONICAL_SITE_ORIGIN}/cbt-practice`,
  `${CANONICAL_SITE_ORIGIN}/practical-exams`,
  `${CANONICAL_SITE_ORIGIN}/nigerian-exams`,
  `${CANONICAL_SITE_ORIGIN}/online-exams`,
  `${CANONICAL_SITE_ORIGIN}/faq`,
  `${CANONICAL_SITE_ORIGIN}/about`,
  `${CANONICAL_SITE_ORIGIN}/?page=enrollment`,
  `${CANONICAL_SITE_ORIGIN}/?page=cbt-registration`,
  `${CANONICAL_SITE_ORIGIN}/?page=question-submission`
];

const PUBLIC_INDEXABLE_PATH_SET = new Set([
  '/',
  '/cbt-practice',
  '/practical-exams',
  '/nigerian-exams',
  '/online-exams',
  '/faq',
  '/about'
]);

const PRIVATE_PATH_PREFIXES = ['/admin', '/student', '/staff', '/classroom'];

export function normalizePathname(pathname: string): string {
  const clean = (pathname || '/').replace(/\/+$/, '');
  return clean || '/';
}

export function isPrivateNoIndexRequest(pathname: string, searchParams: URLSearchParams): boolean {
  const clean = normalizePathname(pathname);
  if (clean.startsWith('/api') || clean === '/health') return true;
  if (PRIVATE_PATH_PREFIXES.some((prefix) => clean === prefix || clean.startsWith(`${prefix}/`))) {
    return true;
  }
  if (
    searchParams.has('portal') ||
    searchParams.has('view') ||
    searchParams.has('resultId') ||
    searchParams.has('verifyCert') ||
    searchParams.has('verify')
  ) {
    return true;
  }
  return false;
}

export function isKnownAppHtmlPath(pathname: string): boolean {
  const clean = normalizePathname(pathname);
  if (PUBLIC_INDEXABLE_PATH_SET.has(clean)) return true;
  return PRIVATE_PATH_PREFIXES.some((prefix) => clean === prefix || clean.startsWith(`${prefix}/`));
}

export function shouldHandleHtmlNavigation(method: string, pathname: string, acceptHeader?: string): boolean {
  if (method !== 'GET' && method !== 'HEAD') return false;
  const clean = pathname || '/';
  if (
    clean.startsWith('/api/') ||
    clean === '/api' ||
    clean === '/health' ||
    clean.startsWith('/assets/') ||
    clean.startsWith('/uploads/') ||
    clean.startsWith('/src/') ||
    clean.startsWith('/node_modules/') ||
    clean.startsWith('/@') ||
    clean.startsWith('/__') ||
    clean === '/countdown-widget.js' ||
    clean === '/file'
  ) {
    return false;
  }
  // File extensions like .js, .css, .jpg, .png, .xml, .txt, .json, .woff2, .html (verification file handled separately)
  const lastSegment = clean.split('/').pop() || '';
  if (lastSegment.includes('.')) {
    return false;
  }
  if (!acceptHeader) return true;
  // Treat browsers, curl */*, and crawlers requesting html/any as HTML navigation unless strictly JSON/media
  return (
    acceptHeader.includes('text/html') ||
    acceptHeader.includes('application/xhtml+xml') ||
    acceptHeader.includes('*/*')
  );
}

export interface ServerRouteSeoResult {
  status: number;
  robotsHeader: string;
  title: string;
  description: string;
  canonicalUrl: string;
  robotsMeta: string;
}

export function resolveServerRouteSeo(pathname: string, search: string): ServerRouteSeoResult {
  const cleanPath = normalizePathname(pathname);
  const searchParams = new URLSearchParams(search || '');
  const meta = getPublicSeoForLocation(cleanPath, search);
  const known = isKnownAppHtmlPath(cleanPath);
  const isPrivate = isPrivateNoIndexRequest(cleanPath, searchParams);

  if (!known) {
    return {
      status: 404,
      robotsHeader: 'noindex, follow',
      title: meta.title,
      description: meta.description,
      canonicalUrl: meta.canonicalUrl,
      robotsMeta: 'noindex, follow'
    };
  }

  return {
    status: 200,
    robotsHeader: isPrivate
      ? 'noindex, nofollow, noarchive'
      : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1',
    title: meta.title,
    description: meta.description,
    canonicalUrl: meta.canonicalUrl,
    robotsMeta: meta.robots
  };
}

function escapeHtmlAttr(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function injectSeoIntoHtml(
  html: string,
  options: {
    pathname: string;
    search: string;
    googleVerificationToken?: string;
    bingVerificationToken?: string;
  }
): { html: string; seo: ServerRouteSeoResult } {
  const seo = resolveServerRouteSeo(options.pathname, options.search);
  const safeTitle = escapeHtmlAttr(seo.title);
  const safeDesc = escapeHtmlAttr(seo.description);
  const safeCanonical = escapeHtmlAttr(seo.canonicalUrl);
  const safeRobots = escapeHtmlAttr(seo.robotsMeta);

  let out = html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
    .replace(
      /<meta\b[^>]*name=["']description["'][^>]*>/i,
      `<meta name="description" content="${safeDesc}" />`
    )
    .replace(
      /<meta\b[^>]*name=["']robots["'][^>]*>/i,
      `<meta name="robots" content="${safeRobots}" />`
    )
    .replace(
      /<meta\b[^>]*name=["']googlebot["'][^>]*>/i,
      `<meta name="googlebot" content="${safeRobots}" />`
    )
    .replace(
      /<meta\b[^>]*name=["']bingbot["'][^>]*>/i,
      `<meta name="bingbot" content="${safeRobots}" />`
    )
    .replace(
      /<link\b[^>]*rel=["']canonical["'][^>]*>/i,
      `<link rel="canonical" href="${safeCanonical}" />`
    )
    .replace(
      /<meta\b[^>]*property=["']og:url["'][^>]*>/i,
      `<meta property="og:url" content="${safeCanonical}" />`
    )
    .replace(
      /<meta\b[^>]*property=["']og:title["'][^>]*>/i,
      `<meta property="og:title" content="${safeTitle}" />`
    )
    .replace(
      /<meta\b[^>]*property=["']og:description["'][^>]*>/i,
      `<meta property="og:description" content="${safeDesc}" />`
    )
    .replace(
      /<meta\b[^>]*name=["']twitter:url["'][^>]*>/i,
      `<meta name="twitter:url" content="${safeCanonical}" />`
    )
    .replace(
      /<meta\b[^>]*name=["']twitter:title["'][^>]*>/i,
      `<meta name="twitter:title" content="${safeTitle}" />`
    )
    .replace(
      /<meta\b[^>]*name=["']twitter:description["'][^>]*>/i,
      `<meta name="twitter:description" content="${safeDesc}" />`
    );

  const verificationTags: string[] = [];
  const gToken = (options.googleVerificationToken || '').trim();
  const bToken = (options.bingVerificationToken || '').trim();
  if (gToken && !/name=["']google-site-verification["']/i.test(out)) {
    verificationTags.push(`<meta name="google-site-verification" content="${escapeHtmlAttr(gToken)}" />`);
  }
  if (bToken && !/name=["']msvalidate\.01["']/i.test(out)) {
    verificationTags.push(`<meta name="msvalidate.01" content="${escapeHtmlAttr(bToken)}" />`);
  }
  if (verificationTags.length > 0) {
    out = out.replace('</head>', `    ${verificationTags.join('\n    ')}\n  </head>`);
  }

  return { html: out, seo };
}

export function buildSitemapXml(lastmod?: string): string {
  const dateStr = lastmod || new Date().toISOString().split('T')[0];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url>
    <loc>${CANONICAL_SITE_ORIGIN}/</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
    <image:image>
      <image:loc>${CANONICAL_SITE_ORIGIN}/og-image.jpg</image:loc>
      <image:title>TonyGists Smart Test Hub — Online CBT, Examinations and Practical Assessment Platform</image:title>
    </image:image>
    <image:image>
      <image:loc>${CANONICAL_SITE_ORIGIN}/logo.jpg</image:loc>
      <image:title>TonyGists Smart Test Hub Official Logo</image:title>
    </image:image>
  </url>
  <url>
    <loc>${CANONICAL_SITE_ORIGIN}/cbt-practice</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>
  <url>
    <loc>${CANONICAL_SITE_ORIGIN}/practical-exams</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>
  <url>
    <loc>${CANONICAL_SITE_ORIGIN}/nigerian-exams</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.9</priority>
  </url>
  <url>
    <loc>${CANONICAL_SITE_ORIGIN}/online-exams</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>
  <url>
    <loc>${CANONICAL_SITE_ORIGIN}/faq</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>
  <url>
    <loc>${CANONICAL_SITE_ORIGIN}/about</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.7</priority>
  </url>
  <url>
    <loc>${CANONICAL_SITE_ORIGIN}/?page=enrollment</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>
  <url>
    <loc>${CANONICAL_SITE_ORIGIN}/?page=cbt-registration</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>
  <url>
    <loc>${CANONICAL_SITE_ORIGIN}/?page=question-submission</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.7</priority>
  </url>
</urlset>`;
}

export function buildRobotsTxt(): string {
  return `# TonyGists Smart Test Hub (STH) — Crawl & Indexing Policy
# Canonical Host: ${CANONICAL_SITE_ORIGIN}

User-agent: Googlebot
Allow: /

User-agent: Bingbot
Allow: /

User-agent: msnbot
Allow: /

User-agent: DuckDuckBot
Allow: /

User-agent: Slurp
Allow: /

User-agent: YandexBot
Allow: /

User-agent: Applebot
Allow: /

# AI Discovery & Answer-Engine Crawlers (Public Educational & Marketing Pages)
User-agent: OAI-SearchBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: GPTBot
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: anthropic-ai
Allow: /

User-agent: *
Allow: /
Allow: /cbt-practice
Allow: /practical-exams
Allow: /nigerian-exams
Allow: /online-exams
Allow: /faq
Allow: /about
Allow: /?page=enrollment
Allow: /?page=cbt-registration
Allow: /?page=question-submission
Allow: /sitemap.xml
Allow: /llms.txt
Allow: /logo.jpg
Allow: /og-image.jpg

# Private Portals, Authenticated Workspaces & Internal APIs (Never Index)
Disallow: /admin
Disallow: /admin/
Disallow: /student
Disallow: /student/
Disallow: /staff
Disallow: /staff/
Disallow: /classroom
Disallow: /classroom/
Disallow: /api/
Disallow: /health
Disallow: /*?portal=
Disallow: /*?view=transcript
Disallow: /*?resultId=

Sitemap: ${CANONICAL_SITE_ORIGIN}/sitemap.xml
`;
}

export function buildLlmsTxt(): string {
  return `# TonyGists Smart Test Hub (STH)

> Official website: ${CANONICAL_SITE_ORIGIN}/
> Contact: tonygists@gmail.com

TonyGists Smart Test Hub (STH) is an online examination and digital assessment platform built for schools, educators, institutions, staff training teams, and students. It supports Computer-Based Testing (CBT) practice, timed online examinations, digital practical and theory assessments evaluated against structured marking rubrics, proctored sessions, digital transcripts, attendance registers, and QR-verifiable certificates.

## Core Verified Platform Capabilities

- **Timed Computer-Based Testing (CBT):** Objective Multiple Choice Question (MCQ) examinations and timed mock assessments with countdown timers, auto-submission on expiry, and instant grading when enabled by the administrator.
- **Online Practical & Theory Assessments:** Structured practical and free-response assessments evaluated against rubric criteria and administrator marking guides.
- **Independent Nigerian Exam Preparation:** Independent practice tracks for secondary school and university CBT readiness, including JAMB UTME, WAEC WASSCE, and NECO SSCE practice assessments.
- **Proctoring & Integrity Controls:** Tab-switch detection, lockdown breach thresholds, and one-time finalization rules to preserve examination integrity.
- **Institutional Management:** Multi-portal architecture separating public landing/enrollment pages from authenticated Student, Staff, and Administrator workspaces, digital student attendance registers, and QR-verified academic transcripts and certificates.

## Important Independent Platform Disclaimer

TonyGists Smart Test Hub is an independent educational testing and CBT practice platform. It is NOT affiliated with, endorsed by, or officially partnered with JAMB, WAEC, NECO, or any government examination board.

## Public Indexable Pages

- [Home & Portal Sign-In](${CANONICAL_SITE_ORIGIN}/)
- [CBT Practice Tests & Timed Online Exams](${CANONICAL_SITE_ORIGIN}/cbt-practice)
- [Online Practical Examinations & Skills Assessment](${CANONICAL_SITE_ORIGIN}/practical-exams)
- [Nigerian Examination & CBT Prep Guide](${CANONICAL_SITE_ORIGIN}/nigerian-exams)
- [Frequently Asked Questions](${CANONICAL_SITE_ORIGIN}/faq)
- [Candidate Enrollment Portal](${CANONICAL_SITE_ORIGIN}/?page=enrollment)
- [CBT Candidate Registration](${CANONICAL_SITE_ORIGIN}/?page=cbt-registration)
- [Question Bank Submission](${CANONICAL_SITE_ORIGIN}/?page=question-submission)

## Restricted / Non-Public Paths

Authenticated dashboards and student/staff records under \`/admin/\`, \`/student/\`, \`/staff/\`, \`/classroom/\`, \`/api/\`, and transcript query views require valid user credentials and are blocked from search engine indexing.
`;
}

export function buildBingSiteAuthXml(token: string): string {
  const safeToken = escapeHtmlAttr(token.trim());
  return `<?xml version="1.0"?>
<users>
\t<user>${safeToken}</user>
</users>`;
}

export function normalizeGoogleVerificationFile(token: string): { filename: string; content: string } | null {
  const clean = token.trim();
  if (!clean) return null;
  // Support either full "google123456.html" or bare verification token
  if (/^google[a-zA-Z0-9_-]+\.html$/i.test(clean)) {
    return {
      filename: clean,
      content: `google-site-verification: ${clean}`
    };
  }
  return null;
}
