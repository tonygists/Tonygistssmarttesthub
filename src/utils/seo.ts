export type PublicSeoSection =
  | 'home'
  | 'about'
  | 'cbt-practice'
  | 'practical-exams'
  | 'nigerian-exams'
  | 'faq'
  | 'contact'
  | 'privacy-policy'
  | 'terms'
  | 'enrollment'
  | 'cbt-registration'
  | 'question-submission'
  | 'verify-certificate'
  | 'verify-receipt'
  | 'not-found';

export interface SeoMetadataDescriptor {
  title: string;
  description: string;
  canonicalUrl: string;
  robots: string;
  ogType?: 'website' | 'article';
}

export const CANONICAL_SITE_ORIGIN = 'https://sth.tonygists.name.ng';
export const DEMO_SITE_ORIGIN = 'https://demosth.tonygists.name.ng';
export const BRAND_OWNER_NAME = 'Tonygists Media and Tech Hub';
export const BRAND_OWNER_WEBSITE = 'https://www.tonygists.name.ng';
export const PRODUCT_TAGLINE = 'Smart Testing. Better Learning. Smarter School Management.';

export const PUBLIC_SEO_ROUTES: Record<
  Exclude<PublicSeoSection, 'not-found' | 'verify-certificate' | 'verify-receipt'>,
  {
    path: string;
    title: string;
    description: string;
    h1: string;
  }
> = {
  home: {
    path: '/',
    title: 'Tonygists Smart Test Hub | CBT, School Management and Assessment Platform',
    description:
      'Tonygists Smart Test Hub is an integrated educational technology platform for CBT examinations, student and staff management, digital attendance, school administration and academic reporting.',
    h1: 'Tonygists Smart Test Hub — Smart Testing. Better Learning. Smarter School Management.'
  },
  about: {
    path: '/about',
    title: 'About Us | Tonygists Smart Test Hub (STH)',
    description:
      'Learn about Tonygists Smart Test Hub, developed under Tonygists Media and Tech Hub to modernise school examinations, CBT testing, student and staff management, and digital attendance.',
    h1: 'About Tonygists Smart Test Hub'
  },
  'cbt-practice': {
    path: '/cbt-practice',
    title: 'CBT Software & Online Examination Platform | Tonygists Smart Test Hub',
    description:
      'Deliver timed computer-based tests (CBT), objective MCQ examinations, automated grading, school-based exam access, and result processing with Tonygists Smart Test Hub.',
    h1: 'Computer-Based Testing (CBT) & Online Examination Platform'
  },
  'practical-exams': {
    path: '/practical-exams',
    title: 'Practical Examinations & Academic Assessment | Tonygists Smart Test Hub',
    description:
      'Conduct structured practical and theory assessments alongside objective CBT examinations with rubric-based evaluation on Tonygists Smart Test Hub.',
    h1: 'Practical Examinations & Academic Assessment'
  },
  'nigerian-exams': {
    path: '/nigerian-exams',
    title: 'CBT Software in Nigeria — School & Exam Prep | Tonygists Smart Test Hub',
    description:
      'Independent Nigerian CBT software and school examination management portal supporting secondary schools, colleges, and JAMB, WAEC, and NECO practice preparation.',
    h1: 'CBT Software in Nigeria — School & Examination Preparation'
  },
  faq: {
    path: '/faq',
    title: 'Frequently Asked Questions | Tonygists Smart Test Hub',
    description:
      'Answers on Tonygists Smart Test Hub CBT examinations, student and staff management, digital attendance registers, reporting, and production versus demo environments.',
    h1: 'Frequently Asked Questions — Tonygists Smart Test Hub'
  },
  contact: {
    path: '/contact',
    title: 'Contact Us | Tonygists Smart Test Hub',
    description:
      'Contact Tonygists Smart Test Hub and Tonygists Media and Tech Hub for institutional onboarding, school assessment inquiries, and official platform support.',
    h1: 'Contact Tonygists Smart Test Hub'
  },
  'privacy-policy': {
    path: '/privacy-policy',
    title: 'Privacy Policy | Tonygists Smart Test Hub',
    description:
      'Read how Tonygists Smart Test Hub protects school, student, staff, attendance, and examination records on the official production platform.',
    h1: 'Privacy Policy — Tonygists Smart Test Hub'
  },
  terms: {
    path: '/terms',
    title: 'Terms and Conditions | Tonygists Smart Test Hub',
    description:
      'Terms and Conditions governing institutional, staff, and student use of Tonygists Smart Test Hub, owned by Tonygists Media and Tech Hub.',
    h1: 'Terms and Conditions — Tonygists Smart Test Hub'
  },
  enrollment: {
    path: '/?page=enrollment',
    title: 'Examination Enrollment Portal | Tonygists Smart Test Hub',
    description:
      'Enroll for scheduled CBT examinations, school assessments, and institutional testing sessions on Tonygists Smart Test Hub.',
    h1: 'Candidate Examination Enrollment Portal'
  },
  'cbt-registration': {
    path: '/?page=cbt-registration',
    title: 'CBT Candidate Registration | Tonygists Smart Test Hub',
    description:
      'Register for Computer-Based Testing (CBT) examinations and digital assessment sessions on Tonygists Smart Test Hub.',
    h1: 'CBT Candidate Registration Portal'
  },
  'question-submission': {
    path: '/?page=question-submission',
    title: 'Question Bank Submission | Tonygists Smart Test Hub',
    description:
      'Submit objective multiple-choice and theory or practical examination questions for academic assessment banks on Tonygists Smart Test Hub.',
    h1: 'Examination Question Submission'
  }
};

function upsertMetaTag(attr: 'name' | 'property', key: string, content: string) {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonicalLink(href: string) {
  if (typeof document === 'undefined') return;
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement('link');
    link.setAttribute('rel', 'canonical');
    document.head.appendChild(link);
  }
  link.setAttribute('href', href);
}

export function applySeoMetadata(meta: SeoMetadataDescriptor) {
  if (typeof document === 'undefined') return;
  document.title = meta.title;
  upsertMetaTag('name', 'description', meta.description);
  upsertMetaTag('name', 'robots', meta.robots);
  upsertMetaTag('name', 'googlebot', meta.robots);
  upsertMetaTag('name', 'bingbot', meta.robots);

  upsertCanonicalLink(meta.canonicalUrl);

  upsertMetaTag('property', 'og:type', meta.ogType || 'website');
  upsertMetaTag('property', 'og:url', meta.canonicalUrl);
  upsertMetaTag('property', 'og:title', meta.title);
  upsertMetaTag('property', 'og:description', meta.description);

  upsertMetaTag('name', 'twitter:url', meta.canonicalUrl);
  upsertMetaTag('name', 'twitter:title', meta.title);
  upsertMetaTag('name', 'twitter:description', meta.description);
}

export function syncSeoVerificationMetaTags(googleToken?: string, bingToken?: string) {
  if (googleToken && googleToken.trim()) {
    upsertMetaTag('name', 'google-site-verification', googleToken.trim());
  }
  if (bingToken && bingToken.trim()) {
    upsertMetaTag('name', 'msvalidate.01', bingToken.trim());
  }
}

export function getPublicSeoForLocation(pathname: string, search: string): SeoMetadataDescriptor {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search || '');
  const pageParam = params.get('page');
  const verifyCert = params.get('verifyCert') || params.get('verify');

  // Private portals, classrooms, and personalized transcript/portal queries must never be indexed
  if (
    cleanPath.startsWith('/admin') ||
    cleanPath.startsWith('/student') ||
    cleanPath.startsWith('/staff') ||
    cleanPath.startsWith('/classroom') ||
    params.has('portal') ||
    params.has('view') ||
    params.has('resultId')
  ) {
    return {
      title: 'Portal Workspace | Tonygists Smart Test Hub',
      description: 'Authenticated institutional workspace on Tonygists Smart Test Hub.',
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}${cleanPath}`,
      robots: 'noindex, nofollow, noarchive'
    };
  }

  if (verifyCert) {
    return {
      title: 'Official Certificate Verification | Tonygists Smart Test Hub',
      description: 'Verify the authenticity of an issued academic or training certificate on Tonygists Smart Test Hub.',
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}/?verify=${encodeURIComponent(verifyCert)}`,
      robots: 'noindex, nofollow'
    };
  }

  const verifyReceipt = params.get('verifyReceipt');
  if (verifyReceipt) {
    return {
      title: 'Official Receipt Verification | Tonygists Smart Test Hub',
      description: 'Verify the authenticity of an issued school fees bursary receipt on Tonygists Smart Test Hub.',
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}/?verifyReceipt=${encodeURIComponent(verifyReceipt)}`,
      robots: 'noindex, nofollow'
    };
  }

  if (pageParam === 'enrollment' || pageParam === 'cbt-registration' || pageParam === 'question-submission') {
    const cfg = PUBLIC_SEO_ROUTES[pageParam];
    return {
      title: cfg.title,
      description: cfg.description,
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}${cfg.path}`,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1'
    };
  }

  if (cleanPath === '/' || cleanPath === '/online-exams') {
    const cfg = PUBLIC_SEO_ROUTES.home;
    return {
      title: cfg.title,
      description: cfg.description,
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}/`,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1'
    };
  }

  const routeMap: Record<string, keyof typeof PUBLIC_SEO_ROUTES> = {
    '/about': 'about',
    '/cbt-practice': 'cbt-practice',
    '/practical-exams': 'practical-exams',
    '/nigerian-exams': 'nigerian-exams',
    '/faq': 'faq',
    '/contact': 'contact',
    '/privacy-policy': 'privacy-policy',
    '/terms': 'terms'
  };

  const matchedKey = routeMap[cleanPath];
  if (matchedKey) {
    const cfg = PUBLIC_SEO_ROUTES[matchedKey];
    return {
      title: cfg.title,
      description: cfg.description,
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}${cfg.path}`,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1'
    };
  }

  return {
    title: '404 Page Not Found | Tonygists Smart Test Hub',
    description: 'The requested page could not be found on Tonygists Smart Test Hub.',
    canonicalUrl: `${CANONICAL_SITE_ORIGIN}${cleanPath}`,
    robots: 'noindex, follow'
  };
}
