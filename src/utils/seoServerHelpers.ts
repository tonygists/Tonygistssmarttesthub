import { getPublicSeoForLocation, CANONICAL_SITE_ORIGIN } from './seo';

export const CANONICAL_SEO_URLS = [
  `${CANONICAL_SITE_ORIGIN}/`,
  `${CANONICAL_SITE_ORIGIN}/about`,
  `${CANONICAL_SITE_ORIGIN}/cbt-practice`,
  `${CANONICAL_SITE_ORIGIN}/practical-exams`,
  `${CANONICAL_SITE_ORIGIN}/nigerian-exams`,
  `${CANONICAL_SITE_ORIGIN}/online-exams`,
  `${CANONICAL_SITE_ORIGIN}/faq`,
  `${CANONICAL_SITE_ORIGIN}/contact`,
  `${CANONICAL_SITE_ORIGIN}/privacy-policy`,
  `${CANONICAL_SITE_ORIGIN}/terms`,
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
  '/about',
  '/contact',
  '/privacy-policy',
  '/terms'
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
      <image:title>Tonygists Smart Test Hub — CBT, School Management and Assessment Platform</image:title>
    </image:image>
    <image:image>
      <image:loc>${CANONICAL_SITE_ORIGIN}/logo.jpg</image:loc>
      <image:title>Tonygists Smart Test Hub Official Logo</image:title>
    </image:image>
  </url>
  <url>
    <loc>${CANONICAL_SITE_ORIGIN}/about</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.9</priority>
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
    <loc>${CANONICAL_SITE_ORIGIN}/faq</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>0.8</priority>
  </url>
  <url>
    <loc>${CANONICAL_SITE_ORIGIN}/contact</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.7</priority>
  </url>
  <url>
    <loc>${CANONICAL_SITE_ORIGIN}/privacy-policy</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>yearly</changefreq>
    <priority>0.5</priority>
  </url>
  <url>
    <loc>${CANONICAL_SITE_ORIGIN}/terms</loc>
    <lastmod>${dateStr}</lastmod>
    <changefreq>yearly</changefreq>
    <priority>0.5</priority>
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
  return `# Tonygists Smart Test Hub (STH) — Crawl & Indexing Policy
# Canonical Production Host: ${CANONICAL_SITE_ORIGIN}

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
Allow: /about
Allow: /cbt-practice
Allow: /practical-exams
Allow: /nigerian-exams
Allow: /online-exams
Allow: /faq
Allow: /contact
Allow: /privacy-policy
Allow: /terms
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
  return `# Tonygists Smart Test Hub (STH)

> Tagline: Smart Testing. Better Learning. Smarter School Management.
> Official Production Platform: ${CANONICAL_SITE_ORIGIN}/
> Demo Environment (Separate): https://demosth.tonygists.name.ng
> Brand Owner: Tonygists Media and Tech Hub (https://www.tonygists.name.ng)
> Contact: tonygists@gmail.com

Tonygists Smart Test Hub (STH) is a comprehensive educational technology platform designed to modernise school examinations, computer-based testing, student administration, staff management, attendance tracking and academic assessment.

## Core Modules

- **Computer-Based Testing (CBT):** Examination creation, question management, scheduling, timed examinations, automatic submission where configured, automatic grading, instructions, availability settings, school-based and authorised student access, examination history, result processing and performance analysis.
- **Student Management:** Student registration, profiles, identification, Student ID and matriculation number verification, school categorisation, class management, student dashboard, academic records, examination eligibility, attendance tracking, performance tracking and reports.
- **School Management:** School registration, profiles, school administrator accounts, school-level student management, school-based examination access, school categorisation, institutional records, school reports and school-level administration.
- **Staff Management:** Staff registration, profiles, identification, Staff ID card generation, staff dashboard, access management, staff promotion examinations, learning and training assessments, school-level staff administration and performance monitoring.
- **Digital Attendance Register:** Daily attendance recording, class attendance registers, present/absent/late/excused records, attendance summaries, attendance percentages, termly calculations following configured school calendars, student attendance history, printable registers and class attendance reports.
- **Academic Administration and Reporting:** Administrative dashboard, student and staff administration, examination and result management, performance and attendance reports, school management, user management, role-based permissions and institutional analytics.

## User Environments

- **Super Administrator:** Overall platform administration, institutional oversight, system configuration and authorised administrative activities.
- **School Administrator:** Management of school records, students, staff, examinations and permitted school activities.
- **Teachers and Staff:** Access to authorised staff tools, class attendance registers, assessments and assigned responsibilities.
- **Students:** Access to the student dashboard, authorised examinations, examination results and permitted student services.

## Important Independent Platform Notice

Tonygists Smart Test Hub is an independent educational technology platform owned by Tonygists Media and Tech Hub. It is NOT affiliated with, endorsed by, or officially partnered with JAMB, WAEC, NECO, or any government examination board.

## Public Indexable Pages

- [Home & Portal Sign-In](${CANONICAL_SITE_ORIGIN}/)
- [About Tonygists Smart Test Hub](${CANONICAL_SITE_ORIGIN}/about)
- [CBT Software & Online Examinations](${CANONICAL_SITE_ORIGIN}/cbt-practice)
- [Practical Examinations & Assessment](${CANONICAL_SITE_ORIGIN}/practical-exams)
- [CBT Software in Nigeria & Exam Prep](${CANONICAL_SITE_ORIGIN}/nigerian-exams)
- [Frequently Asked Questions](${CANONICAL_SITE_ORIGIN}/faq)
- [Contact Us](${CANONICAL_SITE_ORIGIN}/contact)
- [Privacy Policy](${CANONICAL_SITE_ORIGIN}/privacy-policy)
- [Terms and Conditions](${CANONICAL_SITE_ORIGIN}/terms)
- [Candidate Enrollment Portal](${CANONICAL_SITE_ORIGIN}/?page=enrollment)
- [CBT Candidate Registration](${CANONICAL_SITE_ORIGIN}/?page=cbt-registration)
- [Question Bank Submission](${CANONICAL_SITE_ORIGIN}/?page=question-submission)

## Restricted / Non-Public Paths

Authenticated dashboards and student/staff records under \`/admin/\`, \`/student/\`, \`/staff/\`, \`/classroom/\`, \`/api/\`, and transcript query views require valid user credentials and are excluded from search engine indexing.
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
