import React from 'react';
import {
  Award,
  BookOpen,
  CheckCircle,
  Clock,
  Cpu,
  FileCheck,
  GraduationCap,
  HelpCircle,
  Layers,
  ShieldCheck,
  Terminal
} from 'lucide-react';
import { navigateTo } from '../utils/router';
// @ts-ignore
import logoUrl from '../assets/images/tonygists_logo_1781254317413.jpg';

export const HOMEPAGE_FAQS = [
  {
    q: 'What is TonyGists Smart Test Hub (STH)?',
    a: 'TonyGists Smart Test Hub is an online examination and assessment platform built for schools, institutions, staff teams, and students to conduct CBT practice tests, timed online examinations, digital practical assessments, and verified result tracking.'
  },
  {
    q: 'How do students take timed CBT and practical examinations?',
    a: 'Registered candidates sign in through the Student Portal using Google authentication, their assigned Access PIN, or School Registration Number and PIN, select an available assessment, complete objective MCQ or theory and practical tasks within the countdown timer, and submit directly for grading.'
  },
  {
    q: 'Does TonyGists Smart Test Hub support practical and skills assessments?',
    a: 'Yes. Beyond objective multiple-choice CBT tests, educators can create theory and practical assessment questions evaluated against structured marking rubrics and technical competency criteria.'
  },
  {
    q: 'Is TonyGists Smart Test Hub affiliated with JAMB, WAEC, or NECO?',
    a: 'No. TonyGists Smart Test Hub is an independent educational testing and CBT practice platform and has no official affiliation, partnership, or endorsement from JAMB, WAEC, NECO, or any government examination authority.'
  },
  {
    q: 'How are examination results, transcripts, and certificates verified?',
    a: 'Evaluated scores and official transcripts are stored inside authenticated student dashboards, while issued certificates include unique serial references and QR verification links on TonyGists Smart Test Hub.'
  }
];

function handleSpaNav(e: React.MouseEvent<HTMLAnchorElement>, path: string) {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
  e.preventDefault();
  navigateTo(path);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

export const PublicNavigationLinks: React.FC<{ activePath?: string }> = ({ activePath = '/' }) => {
  const links = [
    { href: '/', label: 'Home & Sign In' },
    { href: '/cbt-practice', label: 'CBT Practice' },
    { href: '/practical-exams', label: 'Practical Exams' },
    { href: '/nigerian-exams', label: 'Nigerian Exams Prep' },
    { href: '/faq', label: 'FAQ' },
    { href: '/?page=enrollment', label: 'Exam Enrollment' },
    { href: '/?page=cbt-registration', label: 'CBT Registration' },
    { href: '/?page=question-submission', label: 'Submit Questions' }
  ];

  return (
    <nav aria-label="Public Examination & Assessment Pages" className="flex flex-wrap items-center gap-2 text-xs">
      {links.map((item) => {
        const isActive = activePath === item.href;
        return (
          <a
            key={item.href}
            href={item.href}
            onClick={(e) => handleSpaNav(e, item.href)}
            className={`px-3 py-1.5 rounded-lg border transition-colors ${
              isActive
                ? 'bg-amber-500 text-slate-950 border-amber-400 font-bold'
                : 'bg-slate-900/70 text-slate-300 border-slate-800 hover:text-amber-300 hover:border-amber-500/40'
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
    <div className="border-t border-slate-800/80 bg-slate-950/50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-12">
        {/* Explore Public Examination Tracks */}
        <section aria-labelledby="seo-tracks-heading" className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <h2 id="seo-tracks-heading" className="text-xl sm:text-2xl font-extrabold text-white">
                Explore TonyGists Smart Test Hub — Online Examination &amp; Assessment System
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 mt-1 max-w-3xl">
                Built as a unified <strong className="text-white">digital examination system</strong>,{' '}
                <strong className="text-white">online test platform</strong>, and{' '}
                <strong className="text-white">examination practice portal</strong> for secondary schools, universities, technical trainers, and Nigerian candidates.
              </p>
            </div>
            <PublicNavigationLinks activePath="/" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <article className="bg-slate-900/80 border border-slate-800 rounded-xl p-5 space-y-2.5">
              <div className="flex items-center gap-2 text-amber-400 font-bold text-sm">
                <Clock className="h-4 w-4 shrink-0" />
                <h3>CBT Practice Tests &amp; Timed Online Exams</h3>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Conduct timed Computer-Based Tests (CBT), <strong className="text-slate-100">CBT mock examinations</strong>, and{' '}
                <strong className="text-slate-100">objective Multiple Choice Questions (MCQ)</strong> with automatic timer enforcement, randomization, and immediate performance evaluation.
              </p>
              <a
                href="/cbt-practice"
                onClick={(e) => handleSpaNav(e, '/cbt-practice')}
                className="inline-block text-xs font-bold text-amber-400 hover:text-amber-300 underline underline-offset-4"
              >
                Explore CBT Examination Practice &rarr;
              </a>
            </article>

            <article className="bg-slate-900/80 border border-slate-800 rounded-xl p-5 space-y-2.5">
              <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
                <Cpu className="h-4 w-4 shrink-0" />
                <h3>Practical &amp; Technical Skills Assessments</h3>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Evaluate applied knowledge through <strong className="text-slate-100">online practical examinations</strong>,{' '}
                <strong className="text-slate-100">computer practical tests</strong>,{' '}
                <strong className="text-slate-100">laboratory practical assessments</strong>, and{' '}
                <strong className="text-slate-100">vocational skills evaluations</strong> scored against structured criteria.
              </p>
              <a
                href="/practical-exams"
                onClick={(e) => handleSpaNav(e, '/practical-exams')}
                className="inline-block text-xs font-bold text-emerald-400 hover:text-emerald-300 underline underline-offset-4"
              >
                Explore Practical Examination Portal &rarr;
              </a>
            </article>

            <article className="bg-slate-900/80 border border-slate-800 rounded-xl p-5 space-y-2.5">
              <div className="flex items-center gap-2 text-blue-400 font-bold text-sm">
                <GraduationCap className="h-4 w-4 shrink-0" />
                <h3>Nigerian CBT &amp; Institutional Exam Portal</h3>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Designed for <strong className="text-slate-100">CBT practice Nigeria</strong>,{' '}
                <strong className="text-slate-100">school CBT examination portals</strong>,{' '}
                <strong className="text-slate-100">university CBT practice</strong>, and independent JAMB UTME, WAEC, and NECO preparation.
              </p>
              <a
                href="/nigerian-exams"
                onClick={(e) => handleSpaNav(e, '/nigerian-exams')}
                className="inline-block text-xs font-bold text-blue-400 hover:text-blue-300 underline underline-offset-4"
              >
                Explore Nigerian Exam Preparation &rarr;
              </a>
            </article>
          </div>
        </section>

        {/* How the Digital Examination & Assessment Workflow Works */}
        <section aria-labelledby="seo-how-it-works" className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-6 space-y-4">
            <h2 id="seo-how-it-works" className="text-lg font-extrabold text-white">
              How TonyGists Smart Test Hub Digital Assessments Work
            </h2>
            <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
              <p>
                <strong className="text-white">1. Candidate Registration &amp; Portal Entry:</strong> Students, staff members, and institutional candidates access the <strong className="text-slate-100">student examination portal</strong> using Google Sign-In, an assigned Access PIN, or their School Registration Number and PIN.
              </p>
              <p>
                <strong className="text-white">2. Timed CBT &amp; Practical Question Delivery:</strong> The <strong className="text-slate-100">online exam portal</strong> delivers randomized objective MCQs, structured theory items, and <strong className="text-slate-100">digital practical examination</strong> tasks inside a proctored, timed browser workspace.
              </p>
              <p>
                <strong className="text-white">3. Automated Grading, Transcripts &amp; Certificates:</strong> Objective responses are scored immediately while theory and practical competency answers follow defined marking guides. Results generate verified transcripts and downloadable QR-authenticated certificates when released by administrators.
              </p>
            </div>
          </div>

          <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="text-lg font-extrabold text-white">
              Who Uses the Online Assessment Platform &amp; Candidate Services
            </h2>
            <ul className="space-y-2.5 text-xs text-slate-300 leading-relaxed">
              <li className="flex items-start gap-2">
                <CheckCircle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <span><strong className="text-white">Secondary &amp; Primary Schools:</strong> Termly CBT examinations, continuous assessments, digital attendance registers, and bursary/fee tracking.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <span><strong className="text-white">Universities &amp; Technical Trainers:</strong> Practical CBT examinations, computer practical tests, laboratory assessments, and skills evaluation workflows.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <span><strong className="text-white">Staff &amp; Organizations:</strong> Staff training assessments, workplace compliance quizzes, and promotion examinations.</span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
                <span><strong className="text-white">Direct Public Forms:</strong> Use{' '}
                  <a href="/?page=enrollment" onClick={(e) => handleSpaNav(e, '/?page=enrollment')} className="text-amber-400 underline">Exam Enrollment</a>,{' '}
                  <a href="/?page=cbt-registration" onClick={(e) => handleSpaNav(e, '/?page=cbt-registration')} className="text-amber-400 underline">CBT Registration</a>, or{' '}
                  <a href="/?page=question-submission" onClick={(e) => handleSpaNav(e, '/?page=question-submission')} className="text-amber-400 underline">Question Submission</a>.
                </span>
              </li>
            </ul>
          </div>
        </section>

        {/* Visible FAQ matching JSON-LD FAQPage 1:1 */}
        <section aria-labelledby="seo-faq-heading" className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 id="seo-faq-heading" className="text-lg sm:text-xl font-extrabold text-white flex items-center gap-2">
              <HelpCircle className="h-5 w-5 text-amber-400" />
              Frequently Asked Questions about TonyGists Smart Test Hub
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
              <article key={item.q} className="bg-slate-900/70 border border-slate-800 rounded-xl p-4 space-y-1.5">
                <h3 className="text-sm font-bold text-white">{item.q}</h3>
                <p className="text-xs text-slate-300 leading-relaxed">{item.a}</p>
              </article>
            ))}
          </div>
          <p className="text-[11px] text-slate-400 border-t border-slate-800/80 pt-3">
            <strong>Notice on Public Examinations:</strong> References to JAMB UTME, WAEC WASSCE, or NECO on this platform describe independent mock study and CBT practice preparation only. TonyGists Smart Test Hub is not affiliated with, endorsed by, or officially connected to JAMB, WAEC, NECO, or any external examination body.
          </p>
        </section>
      </div>
    </div>
  );
};

interface PublicTopicLandingPageProps {
  section: 'cbt-practice' | 'practical-exams' | 'nigerian-exams' | 'faq';
}

export const PublicTopicLandingPage: React.FC<PublicTopicLandingPageProps> = ({ section }) => {
  const configs = {
    'cbt-practice': {
      title: 'Online CBT Practice Tests, Mock Examinations & Digital Testing Platform',
      subtitle: 'Prepare with timed objective MCQs, realistic CBT mock exams, and automated evaluation on TonyGists Smart Test Hub.',
      sections: [
        {
          icon: <Clock className="h-5 w-5 text-amber-400" />,
          heading: 'Timed Online Examination & Computer-Based Assessment',
          body: 'Experience structured countdown timers, per-question pacing alerts where enabled, randomized question ordering, and clean four-option objective Multiple Choice Questions (MCQ) designed for focused examination preparation.'
        },
        {
          icon: <ShieldCheck className="h-5 w-5 text-emerald-400" />,
          heading: 'Proctored Security & Academic Integrity',
          body: 'Proctored examination sessions monitor tab switching, focus loss, and fullscreen compliance, ensuring reliable online school examinations, university CBT practice, and professional examination practice.'
        },
        {
          icon: <FileCheck className="h-5 w-5 text-blue-400" />,
          heading: 'CBT Questions, Grading & Official Transcripts',
          body: 'Upon submission, objective CBT questions and answers are graded against verified examiner keys, with configurable result release modes and detailed academic transcripts inside authenticated candidate dashboards.'
        }
      ]
    },
    'practical-exams': {
      title: 'Online Practical Examinations, Technical Competency & Hands-On Skills Assessment',
      subtitle: 'Deliver digital practical assessments, laboratory practical evaluations, computer practical tests, and vocational skills testing.',
      sections: [
        {
          icon: <Terminal className="h-5 w-5 text-emerald-400" />,
          heading: 'Practical Assessment Platform & Computer Practical Tests',
          body: 'TonyGists Smart Test Hub enables instructors and examiners to deploy digital practical examinations alongside objective CBT questions—ideal for computer practical tests, technical workflows, and structured response tasks.'
        },
        {
          icon: <Layers className="h-5 w-5 text-amber-400" />,
          heading: 'Laboratory Practical Assessment & Applied Problem Solving',
          body: 'Educators define practical test questions with criteria-based marking rubrics covering experimental observations, technical procedures, engineering steps, and laboratory analysis.'
        },
        {
          icon: <Award className="h-5 w-5 text-blue-400" />,
          heading: 'Technical Competency & Vocational Skills Evaluation',
          body: 'Combine hands-on skills testing, theory evaluation, and timed practical CBT examination modules to issue verifiable competency records and academic certificates.'
        }
      ]
    },
    'nigerian-exams': {
      title: 'Nigerian Online Examination & CBT Practice Portal',
      subtitle: 'Computer-Based Testing (CBT) practice, secondary school assessments, university prep, and independent JAMB, WAEC & NECO mock study.',
      sections: [
        {
          icon: <BookOpen className="h-5 w-5 text-amber-400" />,
          heading: 'CBT Practice Nigeria — School, University & National Exam Prep',
          body: 'Students across Nigeria use TonyGists Smart Test Hub for secondary school CBT exams, university CBT practice, JAMB UTME preparation, WAEC examination practice, and NECO SSCE CBT practice.'
        },
        {
          icon: <Cpu className="h-5 w-5 text-emerald-400" />,
          heading: 'Online Practical Examination Nigeria & Digital Grading',
          body: 'Institutions combine objective mock tests with theory and online practical examination Nigeria workflows—supporting JSS1–SSS3, technical colleges, and professional training centers.'
        },
        {
          icon: <ShieldCheck className="h-5 w-5 text-blue-400" />,
          heading: 'Independent Educational Practice Platform Disclaimer',
          body: 'TonyGists Smart Test Hub is an independent educational technology platform operated to support student examination preparation. It is not officially affiliated with, sponsored by, or endorsed by JAMB, WAEC, NECO, or any government testing agency.'
        }
      ]
    },
    faq: {
      title: 'Frequently Asked Questions — TonyGists Smart Test Hub',
      subtitle: 'Clear answers on taking online CBT exams, practical assessments, transcripts, certificates, and candidate registration.',
      sections: []
    }
  }[section];

  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 flex flex-col font-sans">
      <header className="border-b border-slate-800 bg-slate-950/90 px-6 py-4">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <a href="/" onClick={(e) => handleSpaNav(e, '/')} className="flex items-center gap-3">
            <img src={logoUrl} alt="TonyGists Smart Test Hub Logo" className="h-11 w-11 object-contain rounded" />
            <div>
              <span className="text-base font-black text-white block">TonyGists Smart Test Hub</span>
              <span className="text-[11px] text-slate-400 font-mono">Online CBT, Exams &amp; Practical Assessments</span>
            </div>
          </a>
          <PublicNavigationLinks activePath={`/${section}`} />
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-10 space-y-10">
        <div className="space-y-3 border-b border-slate-800 pb-6">
          <h1 className="text-2xl sm:text-4xl font-extrabold text-white tracking-tight">{configs.title}</h1>
          <p className="text-sm sm:text-base text-slate-300 max-w-3xl leading-relaxed">{configs.subtitle}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            <a
              href="/"
              onClick={(e) => handleSpaNav(e, '/')}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs"
            >
              Sign In to Student / Staff Portal
            </a>
            <a
              href="/?page=cbt-registration"
              onClick={(e) => handleSpaNav(e, '/?page=cbt-registration')}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs border border-slate-700"
            >
              Register for CBT Practice
            </a>
            <a
              href="/?page=enrollment"
              onClick={(e) => handleSpaNav(e, '/?page=enrollment')}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs border border-slate-700"
            >
              Exam Enrollment Form
            </a>
          </div>
        </div>

        {configs.sections.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {configs.sections.map((sec) => (
              <article key={sec.heading} className="bg-slate-950/70 border border-slate-800 rounded-2xl p-6 space-y-3">
                <div className="flex items-center gap-2">
                  {sec.icon}
                  <h2 className="text-base font-bold text-white">{sec.heading}</h2>
                </div>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{sec.body}</p>
              </article>
            ))}
          </div>
        )}

        <section aria-labelledby="topic-faq" className="space-y-4">
          <h2 id="topic-faq" className="text-xl font-extrabold text-white">
            Frequently Asked Questions
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {HOMEPAGE_FAQS.map((item) => (
              <article key={item.q} className="bg-slate-950/60 border border-slate-800 rounded-xl p-5 space-y-1.5">
                <h3 className="text-sm font-bold text-amber-300">{item.q}</h3>
                <p className="text-xs text-slate-300 leading-relaxed">{item.a}</p>
              </article>
            ))}
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-800 bg-slate-950 py-6 px-6 text-center text-xs text-slate-400">
        © {new Date().getFullYear()} TonyGists Smart Test Hub (https://sth.tonygists.name.ng) — Independent Online CBT, Examination &amp; Practical Assessment Platform.
      </footer>
    </div>
  );
};

export const NotFoundPage: React.FC<{ requestedPath: string }> = ({ requestedPath }) => {
  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 flex flex-col justify-between font-sans">
      <header className="border-b border-slate-800 bg-slate-950 px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <a href="/" onClick={(e) => handleSpaNav(e, '/')} className="flex items-center gap-3">
            <img src={logoUrl} alt="TonyGists Smart Test Hub Logo" className="h-10 w-10 object-contain rounded" />
            <span className="text-base font-black text-white">TonyGists Smart Test Hub</span>
          </a>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-16">
        <div className="max-w-lg w-full bg-slate-950 border border-slate-800 rounded-2xl p-8 text-center space-y-5 shadow-2xl">
          <p className="text-xs font-mono uppercase tracking-widest text-amber-400">HTTP 404 • Page Not Found</p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
            The requested page could not be found
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            No public assessment page or portal matches <code className="px-1.5 py-0.5 bg-slate-900 rounded text-amber-300">{requestedPath}</code>. Use one of the verified public links below to continue.
          </p>
          <div className="flex flex-wrap justify-center gap-2.5 pt-2">
            <a
              href="/"
              onClick={(e) => handleSpaNav(e, '/')}
              className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-extrabold text-xs"
            >
              Return to Homepage
            </a>
            <a
              href="/cbt-practice"
              onClick={(e) => handleSpaNav(e, '/cbt-practice')}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs border border-slate-700"
            >
              CBT Practice Portal
            </a>
            <a
              href="/practical-exams"
              onClick={(e) => handleSpaNav(e, '/practical-exams')}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs border border-slate-700"
            >
              Practical Assessments
            </a>
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-800 bg-slate-950 py-5 px-6 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} TonyGists Smart Test Hub • https://sth.tonygists.name.ng
      </footer>
    </div>
  );
};
