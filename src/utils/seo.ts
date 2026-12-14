export type PublicSeoSection =
  | 'home'
  | 'cbt-practice'
  | 'practical-exams'
  | 'nigerian-exams'
  | 'faq'
  | 'enrollment'
  | 'cbt-registration'
  | 'question-submission'
  | 'verify-certificate'
  | 'not-found';

export interface SeoMetadataDescriptor {
  title: string;
  description: string;
  canonicalUrl: string;
  robots: string;
  ogType?: 'website' | 'article';
}

export const CANONICAL_SITE_ORIGIN = 'https://sth.tonygists.name.ng';

export const PUBLIC_SEO_ROUTES: Record<
  Exclude<PublicSeoSection, 'not-found' | 'verify-certificate'>,
  {
    path: string;
    title: string;
    description: string;
    h1: string;
  }
> = {
  home: {
    path: '/',
    title: 'TonyGists Smart Test Hub | Online CBT, Exams & Practical Tests',
    description:
      'TonyGists Smart Test Hub is an online examination and assessment platform for CBT practice, online tests, practical examinations, quizzes and digital student assessments.',
    h1: 'TonyGists Smart Test Hub – Online CBT, Examinations and Practical Assessments.'
  },
  'cbt-practice': {
    path: '/cbt-practice',
    title: 'CBT Practice Test & Timed Online Exams | TonyGists Smart Test Hub',
    description:
      'Take timed Computer-Based Tests (CBT), mock examinations, objective Multiple Choice Questions (MCQ), and online school tests with instant scoring on TonyGists Smart Test Hub.',
    h1: 'Online CBT Practice Tests, Mock Examinations & Digital Testing Platform'
  },
  'practical-exams': {
    path: '/practical-exams',
    title: 'Online Practical Examination & Skills Assessment | TonyGists Smart Test Hub',
    description:
      'Conduct online practical examinations, computer practical tests, laboratory practical assessments, and technical skills evaluations with structured assessor scoring.',
    h1: 'Online Practical Examinations, Technical Competency & Hands-On Skills Assessment'
  },
  'nigerian-exams': {
    path: '/nigerian-exams',
    title: 'CBT Practice Nigeria — JAMB, WAEC & NECO Prep | TonyGists Smart Test Hub',
    description:
      'Independent Nigerian CBT practice portal for secondary school exams, university CBT preparation, JAMB UTME practice, WAEC WASSCE prep, and NECO SSCE practice.',
    h1: 'Nigerian Online Examination & CBT Practice Portal'
  },
  faq: {
    path: '/faq',
    title: 'Frequently Asked Questions | TonyGists Smart Test Hub',
    description:
      'Learn how TonyGists Smart Test Hub works for online CBT tests, timed examinations, practical assessments, result transcripts, and certificate verification.',
    h1: 'Frequently Asked Questions — TonyGists Smart Test Hub'
  },
  enrollment: {
    path: '/?page=enrollment',
    title: 'Online Examination Enrollment Portal | TonyGists Smart Test Hub',
    description:
      'Enroll for upcoming online CBT examinations, mock tests, and institutional assessments on TonyGists Smart Test Hub.',
    h1: 'Candidate Examination Enrollment Portal'
  },
  'cbt-registration': {
    path: '/?page=cbt-registration',
    title: 'CBT Practice & Candidate Registration | TonyGists Smart Test Hub',
    description:
      'Register for Computer-Based Testing (CBT) practice sessions, JAMB/WAEC/NECO mock tracks, and timed digital assessments on TonyGists Smart Test Hub.',
    h1: 'CBT Candidate Registration Portal'
  },
  'question-submission': {
    path: '/?page=question-submission',
    title: 'Submit CBT & Practical Test Questions | TonyGists Smart Test Hub',
    description:
      'Contribute verified objective multiple-choice and theory/practical examination questions for CBT practice and academic assessment banks.',
    h1: 'CBT & Practical Examination Question Submission'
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
      title: 'Portal Workspace | TonyGists Smart Test Hub',
      description: 'Authenticated workspace on TonyGists Smart Test Hub.',
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}${cleanPath}`,
      robots: 'noindex, nofollow, noarchive'
    };
  }

  if (verifyCert) {
    return {
      title: 'Official Certificate Verification | TonyGists Smart Test Hub',
      description: 'Verify the authenticity of an issued academic or training certificate on TonyGists Smart Test Hub.',
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}/?verify=${encodeURIComponent(verifyCert)}`,
      robots: 'noindex, nofollow'
    };
  }

  if (pageParam === 'enrollment') {
    const cfg = PUBLIC_SEO_ROUTES.enrollment;
    return {
      title: cfg.title,
      description: cfg.description,
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}${cfg.path}`,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1'
    };
  }
  if (pageParam === 'cbt-registration') {
    const cfg = PUBLIC_SEO_ROUTES['cbt-registration'];
    return {
      title: cfg.title,
      description: cfg.description,
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}${cfg.path}`,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1'
    };
  }
  if (pageParam === 'question-submission') {
    const cfg = PUBLIC_SEO_ROUTES['question-submission'];
    return {
      title: cfg.title,
      description: cfg.description,
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}${cfg.path}`,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1'
    };
  }

  if (cleanPath === '/' || cleanPath === '/online-exams' || cleanPath === '/about') {
    const cfg = PUBLIC_SEO_ROUTES.home;
    return {
      title: cfg.title,
      description: cfg.description,
      canonicalUrl:
        cleanPath === '/' ? `${CANONICAL_SITE_ORIGIN}/` : `${CANONICAL_SITE_ORIGIN}/`,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1'
    };
  }
  if (cleanPath === '/cbt-practice') {
    const cfg = PUBLIC_SEO_ROUTES['cbt-practice'];
    return {
      title: cfg.title,
      description: cfg.description,
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}${cfg.path}`,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1'
    };
  }
  if (cleanPath === '/practical-exams') {
    const cfg = PUBLIC_SEO_ROUTES['practical-exams'];
    return {
      title: cfg.title,
      description: cfg.description,
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}${cfg.path}`,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1'
    };
  }
  if (cleanPath === '/nigerian-exams') {
    const cfg = PUBLIC_SEO_ROUTES['nigerian-exams'];
    return {
      title: cfg.title,
      description: cfg.description,
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}${cfg.path}`,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1'
    };
  }
  if (cleanPath === '/faq') {
    const cfg = PUBLIC_SEO_ROUTES.faq;
    return {
      title: cfg.title,
      description: cfg.description,
      canonicalUrl: `${CANONICAL_SITE_ORIGIN}${cfg.path}`,
      robots: 'index, follow, max-image-preview:large, max-snippet:-1'
    };
  }

  return {
    title: '404 Page Not Found | TonyGists Smart Test Hub',
    description: 'The requested page could not be found on TonyGists Smart Test Hub.',
    canonicalUrl: `${CANONICAL_SITE_ORIGIN}${cleanPath}`,
    robots: 'noindex, follow'
  };
}
