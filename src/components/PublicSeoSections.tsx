import React from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  Building2,
  CheckCircle,
  ClipboardCheck,
  Clock,
  Cpu,
  ExternalLink,
  FileCheck,
  Globe,
  GraduationCap,
  HelpCircle,
  Layers,
  Lock,
  Mail,
  Shield,
  ShieldCheck,
  Terminal,
  UserCheck,
  Users
} from 'lucide-react';
import { navigateTo } from '../utils/router';
import {
  BRAND_OWNER_NAME,
  BRAND_OWNER_WEBSITE,
  CANONICAL_SITE_ORIGIN,
  DEMO_SITE_ORIGIN,
  PRODUCT_TAGLINE
} from '../utils/seo';
// @ts-ignore
import logoUrl from '../assets/images/tonygists_logo_1781254317413.jpg';
import { PublicPromotionalPopup } from './PublicPromotionalPopup';

export const HOMEPAGE_FAQS = [
  {
    q: 'What is Tonygists Smart Test Hub (STH)?',
    a: 'Tonygists Smart Test Hub is a comprehensive educational technology platform developed under Tonygists Media and Tech Hub for computer-based testing, student management, school administration, staff management, digital attendance tracking and academic reporting.'
  },
  {
    q: 'How do students take timed CBT and practical examinations?',
    a: 'Authorised candidates sign in through the Student Portal using Google authentication, their assigned Access PIN, or School Registration Number and PIN, select an available examination, complete objective or theory and practical tasks within the timer, and submit directly for grading.'
  },
  {
    q: 'Does Tonygists Smart Test Hub replace paper school attendance registers?',
    a: 'Yes. The Digital Attendance Register supports daily class attendance recording with Present, Absent, Late and Excused statuses, automatic termly calculations aligned with configured school calendars, summaries, attendance percentages, history and printable reports.'
  },
  {
    q: 'Is Tonygists Smart Test Hub affiliated with JAMB, WAEC, or NECO?',
    a: 'No. Tonygists Smart Test Hub is an independent educational technology and CBT practice platform owned by Tonygists Media and Tech Hub and has no official affiliation, partnership, or endorsement from JAMB, WAEC, NECO, or any government examination authority.'
  },
  {
    q: 'How is the main platform different from the demo environment?',
    a: 'https://sth.tonygists.name.ng is the official live production platform serving schools, staff, and students. The separate demonstration environment is available exclusively at https://demosth.tonygists.name.ng and does not share production records.'
  }
];

const CORE_PLATFORM_MODULES = [
  {
    code: 'A',
    title: 'Computer-Based Testing (CBT)',
    icon: <Clock className="h-5 w-5 text-amber-400 shrink-0" />,
    accent: 'border-violet-700/60 hover:border-amber-400/50',
    items: [
      'Examination creation & question management',
      'Examination scheduling & timed examinations',
      'Online examination participation',
      'Automatic submission where configured',
      'Automatic grading & examination instructions',
      'Availability settings & school-based access',
      'Authorised student access & history',
      'Result processing & performance analysis'
    ]
  },
  {
    code: 'B',
    title: 'Student Management',
    icon: <GraduationCap className="h-5 w-5 text-amber-400 shrink-0" />,
    accent: 'border-purple-700/60 hover:border-amber-400/50',
    items: [
      'Student registration, profiles & identification',
      'Student ID & matriculation number verification',
      'School categorisation & class management',
      'Dedicated student dashboard',
      'Academic records & examination eligibility',
      'Student attendance & performance tracking',
      'Comprehensive student reports'
    ]
  },
  {
    code: 'C',
    title: 'School Management',
    icon: <Building2 className="h-5 w-5 text-amber-400 shrink-0" />,
    accent: 'border-violet-700/60 hover:border-amber-400/50',
    items: [
      'School registration & institutional profiles',
      'School administrator accounts',
      'School-level student management',
      'School-based examination access',
      'School categorisation & institutional records',
      'School reports & school-level administration'
    ]
  },
  {
    code: 'D',
    title: 'Staff Management',
    icon: <Users className="h-5 w-5 text-amber-400 shrink-0" />,
    accent: 'border-purple-700/60 hover:border-amber-400/50',
    items: [
      'Staff registration, profiles & identification',
      'Staff ID card generation',
      'Dedicated staff dashboard & access management',
      'Staff promotion examinations',
      'Staff learning & training assessments',
      'School-level staff administration',
      'Staff performance monitoring'
    ]
  },
  {
    code: 'E',
    title: 'Digital Attendance Register',
    icon: <ClipboardCheck className="h-5 w-5 text-amber-400 shrink-0" />,
    accent: 'border-violet-700/60 hover:border-amber-400/50',
    items: [
      'Daily attendance recording & class registers',
      'Present, Absent, Late & Excused records',
      'Attendance summaries & percentages',
      'Termly calculations following configured school calendars',
      'Student attendance history',
      'Printable registers & class attendance reports'
    ]
  },
  {
    code: 'F',
    title: 'Academic Administration & Reporting',
    icon: <BarChart3 className="h-5 w-5 text-amber-400 shrink-0" />,
    accent: 'border-purple-700/60 hover:border-amber-400/50',
    items: [
      'Administrative dashboard & institutional analytics',
      'Student, staff & school administration',
      'Examination & result management',
      'Performance & attendance reports',
      'User management & role-based permissions'
    ]
  }
];

const USER_ROLES = [
  {
    role: 'Super Administrator',
    icon: <Shield className="h-5 w-5 text-amber-400" />,
    description:
      'Responsible for overall platform administration, institutional oversight, system configuration and authorised administrative activities.'
  },
  {
    role: 'School Administrator',
    icon: <Building2 className="h-5 w-5 text-amber-400" />,
    description:
      'Responsible for managing the school’s records, students, staff, examinations and other permitted school activities.'
  },
  {
    role: 'Teachers and Staff',
    icon: <UserCheck className="h-5 w-5 text-amber-400" />,
    description:
      'Access authorised staff tools, class attendance registers, student-related activities, examinations, assessments and other assigned responsibilities.'
  },
  {
    role: 'Students',
    icon: <GraduationCap className="h-5 w-5 text-amber-400" />,
    description:
      'Access their student dashboard, authorised examinations, examination results and other permitted student services.'
  }
];

const CORE_VALUES = [
  'Innovation',
  'Educational Excellence',
  'Integrity',
  'Accuracy',
  'Reliability',
  'Accessibility',
  'Accountability',
  'Continuous Improvement'
];

function handleSpaNav(e: React.MouseEvent<HTMLAnchorElement>, path: string) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  navigateTo(path);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export const PublicNavigationLinks: React.FC<{ activePath?: string }> = ({ activePath = '/' }) => {
  const links = [
    { href: '/', label: 'Home' },
    { href: '/about', label: 'About Us' },
    { href: '/cbt-practice', label: 'CBT Platform' },
    { href: '/practical-exams', label: 'Practical Exams' },
    { href: '/nigerian-exams', label: 'Nigeria CBT' },
    { href: '/faq', label: 'FAQ' },
    { href: '/contact', label: 'Contact' },
    { href: '/?page=enrollment', label: 'Enrollment' },
    { href: '/?page=cbt-registration', label: 'CBT Registration' }
  ];

  return (
    <nav aria-label="Tonygists Smart Test Hub Navigation" className="flex flex-wrap items-center gap-2 text-xs">
      {links.map((item) => {
        const isActive = activePath === item.href;
        return (
          <a
            key={item.href}
            href={item.href}
            onClick={(e) => handleSpaNav(e, item.href)}
            className={`px-3 py-1.5 rounded-lg border transition-colors ${
              isActive
                ? 'bg-amber-400 text-violet-950 border-amber-300 font-bold'
                : 'bg-violet-950/70 text-slate-200 border-violet-800/80 hover:text-amber-300 hover:border-amber-400/50'
            }`}
          >
            {item.label}
          </a>
        );
      })}
    </nav>
  );
};

export const PublicSeoOverviewSections: React.FC = () => {
  return (
    <div className="border-t border-violet-900/70 bg-gradient-to-b from-slate-950 via-[#14072b] to-slate-950">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-12">
        {/* Core Platform Modules */}
        <section aria-labelledby="sth-modules-heading" className="space-y-5">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-widest text-amber-400">
                {PRODUCT_TAGLINE}
              </p>
              <h2 id="sth-modules-heading" className="text-xl sm:text-2xl font-extrabold text-white">
                Integrated Educational Technology &amp; School Management Modules
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 max-w-3xl leading-relaxed">
                <strong className="text-white">Tonygists Smart Test Hub (STH)</strong> brings computer-based testing, student management, school administration, staff management, digital attendance tracking, and academic reporting together in one unified production platform owned by <strong className="text-amber-300">{BRAND_OWNER_NAME}</strong>.
              </p>
            </div>
            <PublicNavigationLinks activePath="/" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {CORE_PLATFORM_MODULES.map((mod) => (
              <article
                key={mod.code}
                className={`bg-violet-950/35 border rounded-xl p-5 space-y-3 transition-colors ${mod.accent}`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-purple-900/60 border border-purple-700/50">
                    {mod.icon}
                  </div>
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 block">
                      Module {mod.code}
                    </span>
                    <h3 className="text-sm font-bold text-white">{mod.title}</h3>
                  </div>
                </div>
                <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed">
                  {mod.items.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        {/* User Environments */}
        <section aria-labelledby="sth-roles-heading" className="space-y-4">
          <div className="space-y-1">
            <h2 id="sth-roles-heading" className="text-lg sm:text-xl font-extrabold text-white">
              Role-Based Environments Built for Every Institution
            </h2>
            <p className="text-xs text-slate-300 max-w-3xl">
              Clear separation of responsibilities ensures Super Administrators, School Administrators, Teachers and Staff, and Students each access the exact tools permitted for their role.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {USER_ROLES.map((item) => (
              <article
                key={item.role}
                className="bg-slate-900/80 border border-violet-800/60 rounded-xl p-5 space-y-2"
              >
                <div className="p-2 rounded-lg bg-violet-950 border border-violet-800/70 w-fit">
                  {item.icon}
                </div>
                <h3 className="text-sm font-bold text-white">{item.role}</h3>
                <p className="text-xs text-slate-300 leading-relaxed">{item.description}</p>
              </article>
            ))}
          </div>
        </section>

        {/* Quick Links & Production vs Demo Distinction */}
        <section aria-labelledby="sth-services-heading" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-violet-950/35 border border-violet-800/60 rounded-xl p-6 space-y-3">
            <h2 id="sth-services-heading" className="text-lg font-extrabold text-white">
              About Tonygists Smart Test Hub
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Tonygists Smart Test Hub is an innovative educational technology solution developed under <strong className="text-white">{BRAND_OWNER_NAME}</strong> to help primary schools, secondary schools, colleges, educational institutions, teachers, students, administrators, and organisations simplify examinations and academic administration.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <a
                href="/about"
                onClick={(e) => handleSpaNav(e, '/about')}
                className="text-xs font-bold text-amber-400 hover:text-amber-300 underline underline-offset-4"
              >
                Read Our Mission, Vision &amp; Values &rarr;
              </a>
              <a
                href="/?page=enrollment"
                onClick={(e) => handleSpaNav(e, '/?page=enrollment')}
                className="text-xs font-bold text-purple-300 hover:text-amber-300 underline underline-offset-4"
              >
                Exam Enrollment &rarr;
              </a>
              <a
                href="/?page=cbt-registration"
                onClick={(e) => handleSpaNav(e, '/?page=cbt-registration')}
                className="text-xs font-bold text-purple-300 hover:text-amber-300 underline underline-offset-4"
              >
                CBT Registration &rarr;
              </a>
              <a
                href="/?page=question-submission"
                onClick={(e) => handleSpaNav(e, '/?page=question-submission')}
                className="text-xs font-bold text-purple-300 hover:text-amber-300 underline underline-offset-4"
              >
                Submit Questions &rarr;
              </a>
            </div>
          </div>

          <div className="bg-slate-900/80 border border-violet-800/60 rounded-xl p-6 space-y-3">
            <h2 className="text-lg font-extrabold text-white">
              Official Production Platform &amp; Demo Environment
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              You are viewing the <strong className="text-amber-300">official live production platform</strong> (<code className="text-amber-200">{CANONICAL_SITE_ORIGIN}</code>), where authorised schools, administrators, staff, and students manage live academic records and examinations.
            </p>
            <p className="text-xs text-slate-300 leading-relaxed">
              The separate demonstration environment is available exclusively at{' '}
              <a
                href={DEMO_SITE_ORIGIN}
                target="_blank"
                rel="noopener noreferrer"
                className="text-amber-400 hover:text-amber-300 underline underline-offset-4"
              >
                {DEMO_SITE_ORIGIN}
              </a>{' '}
              and remains strictly isolated from production data.
            </p>
          </div>
        </section>

        {/* Visible FAQ matching JSON-LD FAQPage 1:1 */}
        <section aria-labelledby="seo-faq-heading" className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 id="seo-faq-heading" className="text-lg sm:text-xl font-extrabold text-white flex items-center gap-2">
              <HelpCircle className="h-5 w-5 text-amber-400" />
              Frequently Asked Questions about Tonygists Smart Test Hub
            </h2>
            <a
              href="/faq"
              onClick={(e) => handleSpaNav(e, '/faq')}
              className="text-xs font-bold text-amber-400 hover:text-amber-300 underline underline-offset-4"
            >
              View Full FAQ Page &rarr;
            </a>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {HOMEPAGE_FAQS.map((item) => (
              <article key={item.q} className="bg-slate-900/75 border border-violet-900/70 rounded-xl p-4 space-y-1.5">
                <h3 className="text-sm font-bold text-white">{item.q}</h3>
                <p className="text-xs text-slate-300 leading-relaxed">{item.a}</p>
              </article>
            ))}
          </div>
          <p className="text-[11px] text-slate-400 border-t border-violet-900/60 pt-3">
            <strong>Notice on Public Examinations:</strong> References to JAMB UTME, WAEC WASSCE, or NECO on this platform describe independent mock study and CBT practice preparation only. Tonygists Smart Test Hub is owned by {BRAND_OWNER_NAME} and is not affiliated with, endorsed by, or officially connected to JAMB, WAEC, NECO, or any external examination body.
          </p>
        </section>
      </div>
    </div>
  );
};

export type PublicTopicSection =
  | 'about'
  | 'cbt-practice'
  | 'practical-exams'
  | 'nigerian-exams'
  | 'faq'
  | 'contact'
  | 'privacy-policy'
  | 'terms';

interface PublicTopicLandingPageProps {
  section: PublicTopicSection;
}

const PublicFooter: React.FC = () => (
  <footer className="border-t border-violet-900/80 bg-[#0d041d] py-7 px-6">
    <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-300">
      <div className="text-center sm:text-left space-y-1">
        <p className="font-semibold text-white">
          © {new Date().getFullYear()} {BRAND_OWNER_NAME}. All rights reserved.
        </p>
        <p className="text-[11px] text-slate-400">
          Tonygists Smart Test Hub (STH) — Official Production Platform ({CANONICAL_SITE_ORIGIN})
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-4 text-xs">
        <a href="/about" onClick={(e) => handleSpaNav(e, '/about')} className="hover:text-amber-400">About</a>
        <a href="/cbt-practice" onClick={(e) => handleSpaNav(e, '/cbt-practice')} className="hover:text-amber-400">CBT Platform</a>
        <a href="/practical-exams" onClick={(e) => handleSpaNav(e, '/practical-exams')} className="hover:text-amber-400">Practical Exams</a>
        <a href="/faq" onClick={(e) => handleSpaNav(e, '/faq')} className="hover:text-amber-400">FAQ</a>
        <a href="/contact" onClick={(e) => handleSpaNav(e, '/contact')} className="hover:text-amber-400">Contact</a>
        <a href="/privacy-policy" onClick={(e) => handleSpaNav(e, '/privacy-policy')} className="hover:text-amber-400">Privacy Policy</a>
        <a href="/terms" onClick={(e) => handleSpaNav(e, '/terms')} className="hover:text-amber-400">Terms</a>
        <a href="/sitemap.xml" className="hover:text-amber-400">Sitemap</a>
      </div>
    </div>
  </footer>
);

export const PublicTopicLandingPage: React.FC<PublicTopicLandingPageProps> = ({ section }) => {
  const configs: Record<
    PublicTopicSection,
    {
      title: string;
      subtitle: string;
      sections: Array<{ icon: React.ReactNode; heading: string; body: string }>;
    }
  > = {
    about: {
      title: 'About Tonygists Smart Test Hub',
      subtitle: PRODUCT_TAGLINE,
      sections: []
    },
    'cbt-practice': {
      title: 'Computer-Based Testing (CBT) & Online Examination Platform',
      subtitle:
        'Create, schedule, deliver, and grade timed computer-based tests and institutional examinations inside Tonygists Smart Test Hub.',
      sections: [
        {
          icon: <Clock className="h-5 w-5 text-amber-400" />,
          heading: 'Examination Creation & Timed Delivery',
          body: 'Administrators create examinations, manage question banks, configure examination instructions and availability windows, schedule sessions, and enforce countdown timers with automatic submission where configured.'
        },
        {
          icon: <ShieldCheck className="h-5 w-5 text-amber-400" />,
          heading: 'School-Based & Authorised Student Access',
          body: 'Restrict examination participation by school, class, and authorised student eligibility rules. Proctored sessions monitor focus and lockdown integrity for dependable academic assessments.'
        },
        {
          icon: <FileCheck className="h-5 w-5 text-amber-400" />,
          heading: 'Automatic Grading & Result Processing',
          body: 'Objective responses are automatically graded against examiner keys, maintaining complete examination history, result processing, performance analysis, and official transcripts.'
        }
      ]
    },
    'practical-exams': {
      title: 'Practical Examinations & Academic Assessment',
      subtitle:
        'Deliver structured practical and theory assessments alongside objective CBT examinations on Tonygists Smart Test Hub.',
      sections: [
        {
          icon: <Terminal className="h-5 w-5 text-amber-400" />,
          heading: 'Practical & Theory Question Support',
          body: 'Educators configure theory and practical assessment questions evaluated against structured marking rubrics and defined criteria alongside standard objective tests.'
        },
        {
          icon: <Layers className="h-5 w-5 text-amber-400" />,
          heading: 'Competency Tracking & History',
          body: 'Keep structured academic assessment records connected to student profiles, class categorisations, and examination histories inside each institution’s workspace.'
        },
        {
          icon: <Award className="h-5 w-5 text-amber-400" />,
          heading: 'Verified Academic Records & Certificates',
          body: 'Released assessment outcomes produce official transcripts and downloadable certificates with unique serial references and QR verification links.'
        }
      ]
    },
    'nigerian-exams': {
      title: 'CBT Software in Nigeria — School & Examination Preparation',
      subtitle:
        'An integrated school management and computer-based testing platform supporting schools, colleges, and independent JAMB, WAEC & NECO preparation.',
      sections: [
        {
          icon: <BookOpen className="h-5 w-5 text-amber-400" />,
          heading: 'Built for Schools, Colleges & Institutions',
          body: 'Primary schools, secondary schools, colleges, and training institutions across Nigeria use Tonygists Smart Test Hub to manage CBT examinations, student administration, staff assessments, and digital attendance registers.'
        },
        {
          icon: <Cpu className="h-5 w-5 text-amber-400" />,
          heading: 'Digital Attendance & School Administration',
          body: 'Replace paper attendance registers with daily class recording, automatic termly attendance calculations, printable registers, and school-level reporting in one system.'
        },
        {
          icon: <ShieldCheck className="h-5 w-5 text-amber-400" />,
          heading: 'Independent Platform Notice',
          body: 'Tonygists Smart Test Hub is an independent educational technology platform owned by Tonygists Media and Tech Hub. It is not affiliated with, sponsored by, or endorsed by JAMB, WAEC, NECO, or any government examination authority.'
        }
      ]
    },
    faq: {
      title: 'Frequently Asked Questions — Tonygists Smart Test Hub',
      subtitle:
        'Clear answers on CBT examinations, student and staff management, digital attendance registers, reporting, and official platform environments.',
      sections: []
    },
    contact: {
      title: 'Contact Tonygists Smart Test Hub',
      subtitle: 'Official communication channels for school onboarding, platform inquiries, and support.',
      sections: []
    },
    'privacy-policy': {
      title: 'Privacy Policy',
      subtitle: 'How Tonygists Smart Test Hub handles school, student, staff, attendance, and examination information.',
      sections: []
    },
    terms: {
      title: 'Terms and Conditions',
      subtitle: 'Official terms governing the use of Tonygists Smart Test Hub (STH), owned by Tonygists Media and Tech Hub.',
      sections: []
    }
  };

  const config = configs[section];

  return (
    <div className="min-h-screen bg-gradient-to-b from-[#170733] via-slate-950 to-slate-950 text-slate-100 flex flex-col font-sans">
      <header className="border-b border-violet-900/80 bg-[#120529]/95 backdrop-blur px-6 py-4 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <a href="/" onClick={(e) => handleSpaNav(e, '/')} className="flex items-center gap-3">
            <img src={logoUrl} alt="Tonygists Smart Test Hub Logo" className="h-11 w-11 object-contain rounded-lg border border-amber-400/40" />
            <div>
              <span className="text-base font-black text-white block tracking-tight">
                Tonygists <span className="text-amber-400">Smart Test Hub</span>
              </span>
              <span className="text-[11px] text-purple-200/80 block">
                {PRODUCT_TAGLINE}
              </span>
            </div>
          </a>
          <PublicNavigationLinks activePath={`/${section}`} />
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-10 space-y-10">
        <div className="space-y-3 border-b border-violet-800/70 pb-6">
          <span className="text-[11px] font-bold uppercase tracking-widest text-amber-400">
            {BRAND_OWNER_NAME} • STH
          </span>
          <h1 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight">{config.title}</h1>
          <p className="text-sm sm:text-base text-purple-100/85 max-w-3xl leading-relaxed">{config.subtitle}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <a
              href="/"
              onClick={(e) => handleSpaNav(e, '/')}
              className="px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-violet-950 font-extrabold text-xs transition"
            >
              Sign In to Portal
            </a>
            <a
              href="/?page=cbt-registration"
              onClick={(e) => handleSpaNav(e, '/?page=cbt-registration')}
              className="px-4 py-2 rounded-xl bg-violet-900/70 hover:bg-violet-800 text-white font-bold text-xs border border-violet-700 transition"
            >
              CBT Registration
            </a>
            <a
              href="/?page=enrollment"
              onClick={(e) => handleSpaNav(e, '/?page=enrollment')}
              className="px-4 py-2 rounded-xl bg-violet-900/70 hover:bg-violet-800 text-white font-bold text-xs border border-violet-700 transition"
            >
              Exam Enrollment
            </a>
          </div>
        </div>

        {/* Dedicated About Us Content */}
        {section === 'about' && (
          <div className="space-y-10">
            <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <article className="lg:col-span-2 bg-violet-950/40 border border-violet-800/70 rounded-2xl p-6 sm:p-8 space-y-4">
                <h2 className="text-xl font-extrabold text-white">About Tonygists Smart Test Hub</h2>
                <p className="text-sm text-slate-200 leading-relaxed">
                  Tonygists Smart Test Hub is an innovative educational technology solution developed under Tonygists Media and Tech Hub.
                </p>
                <p className="text-sm text-slate-200 leading-relaxed">
                  The platform is designed to simplify school administration and modernise academic assessment through digital technology.
                </p>
                <p className="text-sm text-slate-200 leading-relaxed">
                  We provide educational institutions with tools for computer-based examinations, student management, staff administration, attendance monitoring, academic performance tracking and institutional reporting.
                </p>
                <p className="text-sm text-slate-200 leading-relaxed">
                  Our goal is to help schools transition from complicated manual processes to more organised, efficient and accessible digital operations.
                </p>
              </article>

              <div className="space-y-4">
                <article className="bg-purple-950/50 border border-purple-700/60 rounded-2xl p-6 space-y-2">
                  <h2 className="text-base font-extrabold text-amber-400">Our Mission</h2>
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                    To empower educational institutions with reliable and innovative technology that simplifies examinations, improves academic administration and supports better educational outcomes.
                  </p>
                </article>
                <article className="bg-violet-950/50 border border-violet-700/60 rounded-2xl p-6 space-y-2">
                  <h2 className="text-base font-extrabold text-amber-400">Our Vision</h2>
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                    To become a trusted educational technology platform supporting schools and institutions across Africa and beyond through innovation, accessibility and digital transformation.
                  </p>
                </article>
              </div>
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-extrabold text-white">Our Core Values</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {CORE_VALUES.map((val) => (
                  <div
                    key={val}
                    className="bg-slate-900/80 border border-violet-800/60 rounded-xl p-4 flex items-center gap-2.5 text-xs sm:text-sm font-bold text-white"
                  >
                    <CheckCircle className="h-4 w-4 text-amber-400 shrink-0" />
                    <span>{val}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-extrabold text-white">Platform Modules</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {CORE_PLATFORM_MODULES.map((mod) => (
                  <article key={mod.code} className={`bg-violet-950/35 border rounded-xl p-5 space-y-3 ${mod.accent}`}>
                    <div className="flex items-center gap-2.5">
                      <div className="p-2 rounded-lg bg-purple-900/60 border border-purple-700/50">
                        {mod.icon}
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 block">
                          Category {mod.code}
                        </span>
                        <h3 className="text-sm font-bold text-white">{mod.title}</h3>
                      </div>
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-300 leading-relaxed">
                      {mod.items.map((item) => (
                        <li key={item} className="flex items-start gap-2">
                          <CheckCircle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            </section>

            <section className="space-y-4">
              <h2 className="text-xl font-extrabold text-white">Platform User Environments</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {USER_ROLES.map((item) => (
                  <article key={item.role} className="bg-slate-900/80 border border-violet-800/60 rounded-xl p-5 space-y-2">
                    <div className="p-2 rounded-lg bg-violet-950 border border-violet-800/70 w-fit">{item.icon}</div>
                    <h3 className="text-sm font-bold text-white">{item.role}</h3>
                    <p className="text-xs text-slate-300 leading-relaxed">{item.description}</p>
                  </article>
                ))}
              </div>
            </section>

            <section className="bg-slate-900/85 border border-amber-400/30 rounded-2xl p-6 space-y-2">
              <h2 className="text-base font-extrabold text-amber-400">Production Platform Notice</h2>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                <strong>Official Production Platform:</strong>{' '}
                <a href={CANONICAL_SITE_ORIGIN} className="text-amber-300 underline underline-offset-4">
                  {CANONICAL_SITE_ORIGIN}
                </a>{' '}
                — live environment for schools, administrators, staff, and students.
              </p>
              <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                <strong>Separate Demo Environment:</strong>{' '}
                <a href={DEMO_SITE_ORIGIN} target="_blank" rel="noopener noreferrer" className="text-amber-300 underline underline-offset-4">
                  {DEMO_SITE_ORIGIN}
                </a>{' '}
                — isolated demonstration environment that does not connect to production records.
              </p>
            </section>
          </div>
        )}

        {/* Dedicated Contact Content */}
        {section === 'contact' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <article className="bg-violet-950/40 border border-violet-800/70 rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2 text-amber-400 font-bold">
                <Mail className="h-5 w-5" />
                <h2 className="text-lg text-white">Direct Contact</h2>
              </div>
              <p className="text-sm text-slate-200 leading-relaxed">
                For school onboarding, institutional inquiries, examination setup support, or official partnership communications, reach our team directly:
              </p>
              <div className="space-y-2 text-sm text-slate-200">
                <p>
                  <strong className="text-amber-300">Email:</strong>{' '}
                  <a href="mailto:tonygists@gmail.com" className="underline hover:text-amber-300">
                    tonygists@gmail.com
                  </a>
                </p>
                <p>
                  <strong className="text-amber-300">Brand Owner:</strong> {BRAND_OWNER_NAME}
                </p>
                <p>
                  <strong className="text-amber-300">Company Website:</strong>{' '}
                  <a href={BRAND_OWNER_WEBSITE} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline hover:text-amber-300">
                    {BRAND_OWNER_WEBSITE} <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </p>
              </div>
            </article>

            <article className="bg-slate-900/80 border border-violet-800/70 rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2 text-amber-400 font-bold">
                <Globe className="h-5 w-5" />
                <h2 className="text-lg text-white">Official Platform Links</h2>
              </div>
              <ul className="space-y-3 text-sm text-slate-200">
                <li>
                  <strong className="text-white block">Main Production Platform</strong>
                  <a href={CANONICAL_SITE_ORIGIN} className="text-amber-300 underline text-xs">
                    {CANONICAL_SITE_ORIGIN}
                  </a>
                </li>
                <li>
                  <strong className="text-white block">Demo Environment (Isolated)</strong>
                  <a href={DEMO_SITE_ORIGIN} target="_blank" rel="noopener noreferrer" className="text-amber-300 underline text-xs">
                    {DEMO_SITE_ORIGIN}
                  </a>
                </li>
                <li>
                  <strong className="text-white block">Tonygists Media and Tech Hub</strong>
                  <a href={BRAND_OWNER_WEBSITE} target="_blank" rel="noopener noreferrer" className="text-amber-300 underline text-xs">
                    {BRAND_OWNER_WEBSITE}
                  </a>
                </li>
              </ul>
            </article>
          </div>
        )}

        {/* Dedicated Privacy Policy Content */}
        {section === 'privacy-policy' && (
          <article className="bg-violet-950/35 border border-violet-800/70 rounded-2xl p-6 sm:p-8 space-y-6 text-sm text-slate-200 leading-relaxed">
            <section className="space-y-2">
              <h2 className="text-lg font-bold text-amber-300 flex items-center gap-2">
                <Lock className="h-4 w-4" /> 1. Information We Handle
              </h2>
              <p>
                Tonygists Smart Test Hub (STH), operated by {BRAND_OWNER_NAME}, processes institutional and user information strictly required to deliver educational services—including account profile details, school and class assignments, student and staff identification records, attendance registers, examination submissions, grades, transcripts, and issued certificates.
              </p>
            </section>
            <section className="space-y-2">
              <h2 className="text-lg font-bold text-amber-300">2. Purpose &amp; Access Control</h2>
              <p>
                Records are used solely for educational administration, computer-based testing, examination integrity, attendance calculation, reporting, and authorised institutional notifications. Access is restricted by role-based permissions separating Super Administrators, School Administrators, Teachers and Staff, and Students.
              </p>
            </section>
            <section className="space-y-2">
              <h2 className="text-lg font-bold text-amber-300">3. Environment Isolation</h2>
              <p>
                Live institutional and student records reside exclusively on the production platform ({CANONICAL_SITE_ORIGIN}). The separate demonstration environment ({DEMO_SITE_ORIGIN}) does not connect to or expose production data.
              </p>
            </section>
            <section className="space-y-2">
              <h2 className="text-lg font-bold text-amber-300">4. Private Search Exclusion &amp; Contact</h2>
              <p>
                Authenticated dashboards, student profiles, examination answers, transcripts, and staff workspaces are excluded from public search indexing. For privacy questions or institutional data requests, contact{' '}
                <a href="mailto:tonygists@gmail.com" className="text-amber-300 underline">tonygists@gmail.com</a>.
              </p>
            </section>
          </article>
        )}

        {/* Dedicated Terms and Conditions Content */}
        {section === 'terms' && (
          <article className="bg-violet-950/35 border border-violet-800/70 rounded-2xl p-6 sm:p-8 space-y-6 text-sm text-slate-200 leading-relaxed">
            <section className="space-y-2">
              <h2 className="text-lg font-bold text-amber-300">1. Platform Ownership</h2>
              <p>
                Tonygists Smart Test Hub (STH) is an educational technology platform owned and operated by {BRAND_OWNER_NAME} ({BRAND_OWNER_WEBSITE}). All platform branding, visual identity, and software rights remain the property of {BRAND_OWNER_NAME}.
              </p>
            </section>
            <section className="space-y-2">
              <h2 className="text-lg font-bold text-amber-300">2. Authorised Use &amp; Account Security</h2>
              <p>
                Schools, administrators, staff, and students must use only their assigned accounts and access credentials. Users may not share examination PINs, attempt unauthorised access to restricted records, or bypass examination eligibility and security controls.
              </p>
            </section>
            <section className="space-y-2">
              <h2 className="text-lg font-bold text-amber-300">3. Examination Conduct &amp; Academic Records</h2>
              <p>
                Candidates participating in timed or proctored examinations must adhere to configured examination instructions and integrity policies. Institutional records, attendance calculations, and results remain governed by each participating school’s policies.
              </p>
            </section>
            <section className="space-y-2">
              <h2 className="text-lg font-bold text-amber-300">4. Independent Platform Statement</h2>
              <p>
                References to JAMB, WAEC, or NECO relate strictly to independent practice preparation and school readiness. Tonygists Smart Test Hub has no official affiliation or endorsement from any external examination board.
              </p>
            </section>
          </article>
        )}

        {/* Topic Sections for CBT / Practical / Nigerian Exams */}
        {config.sections.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {config.sections.map((sec) => (
              <article key={sec.heading} className="bg-violet-950/35 border border-violet-800/70 rounded-2xl p-6 space-y-3">
                <div className="flex items-center gap-2">
                  {sec.icon}
                  <h2 className="text-base font-bold text-white">{sec.heading}</h2>
                </div>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{sec.body}</p>
              </article>
            ))}
          </div>
        )}

        {/* FAQs on FAQ & topic pages */}
        {(section === 'faq' || section === 'cbt-practice' || section === 'practical-exams' || section === 'nigerian-exams') && (
          <section aria-labelledby="topic-faq" className="space-y-4">
            <h2 id="topic-faq" className="text-xl font-extrabold text-white">
              Frequently Asked Questions
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {HOMEPAGE_FAQS.map((item) => (
                <article key={item.q} className="bg-slate-900/75 border border-violet-900/70 rounded-xl p-5 space-y-1.5">
                  <h3 className="text-sm font-bold text-amber-300">{item.q}</h3>
                  <p className="text-xs text-slate-300 leading-relaxed">{item.a}</p>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>

      <PublicPromotionalPopup />
      <PublicFooter />
    </div>
  );
};

export const NotFoundPage: React.FC<{ requestedPath: string }> = ({ requestedPath }) => {
  return (
    <div className="min-h-screen bg-gradient-to-b from-[#170733] via-slate-950 to-slate-950 text-slate-100 flex flex-col justify-between font-sans">
      <header className="border-b border-violet-900/80 bg-[#120529] px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <a href="/" onClick={(e) => handleSpaNav(e, '/')} className="flex items-center gap-3">
            <img src={logoUrl} alt="Tonygists Smart Test Hub Logo" className="h-10 w-10 object-contain rounded-lg border border-amber-400/40" />
            <span className="text-base font-black text-white">
              Tonygists <span className="text-amber-400">Smart Test Hub</span>
            </span>
          </a>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-16">
        <div className="max-w-lg w-full bg-violet-950/40 border border-violet-800/70 rounded-2xl p-8 text-center space-y-5 shadow-2xl">
          <p className="text-xs font-mono uppercase tracking-widest text-amber-400">HTTP 404 • Page Not Found</p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
            The requested page could not be found
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            No public page matches <code className="px-1.5 py-0.5 bg-slate-900 rounded text-amber-300">{requestedPath}</code>. Use one of the official links below to continue.
          </p>
          <div className="flex flex-wrap justify-center gap-2.5 pt-2">
            <a
              href="/"
              onClick={(e) => handleSpaNav(e, '/')}
              className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-violet-950 font-extrabold text-xs"
            >
              Return to Homepage
            </a>
            <a
              href="/about"
              onClick={(e) => handleSpaNav(e, '/about')}
              className="px-4 py-2.5 rounded-xl bg-violet-900 hover:bg-violet-800 text-white font-bold text-xs border border-violet-700"
            >
              About Us
            </a>
            <a
              href="/contact"
              onClick={(e) => handleSpaNav(e, '/contact')}
              className="px-4 py-2.5 rounded-xl bg-violet-900 hover:bg-violet-800 text-white font-bold text-xs border border-violet-700"
            >
              Contact
            </a>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
};
