import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { TOOLS } from '../tools.config.js';
import { updateDocumentSeo } from '../lib/seo.js';
import ToolIcon from '../components/ToolIcon.jsx';

const CATEGORIES = [
  { key: 'all', label: 'All' },
  { key: 'organize', label: 'Organize' },
  { key: 'convert', label: 'Convert' },
  { key: 'edit', label: 'Edit' },
  { key: 'optimize', label: 'Optimize' },
  { key: 'security', label: 'Security' },
];

const FEATURE_CARDS = [
  {
    title: 'Work Directly on Your Files',
    desc: 'Highlight, draw, add text, crop margins, or stamp watermarks right inside your browser with zero uploads.',
    cta: 'Edit a PDF now',
    to: '/annotate',
    badge: 'Annotate & Edit',
    accent: 'from-violet-500/15 to-indigo-500/15 dark:from-violet-950/60 dark:to-indigo-950/60',
  },
  {
    title: 'Digital Signatures Made Easy',
    desc: 'Draw or type your signature, place it on any page, and download your signed document in seconds.',
    cta: 'Try Sign PDF',
    to: '/sign',
    badge: 'eSign',
    accent: 'from-sky-500/15 to-cyan-500/15 dark:from-sky-950/60 dark:to-cyan-950/60',
  },
  {
    title: 'Create the Perfect Document',
    desc: 'Merge multiple PDFs, split page ranges, reorder or rotate pages, and convert images to PDF effortlessly.',
    cta: 'Merge PDFs',
    to: '/merge',
    badge: 'Organize',
    accent: 'from-amber-500/15 to-orange-500/15 dark:from-amber-950/60 dark:to-orange-950/60',
  },
  {
    title: 'Shrink & Secure in Seconds',
    desc: 'Compress PDFs to an exact target size (KB/MB) or protect sensitive files with 256-bit AES encryption.',
    cta: 'Compress PDF',
    to: '/compress',
    badge: 'Optimize',
    accent: 'from-emerald-500/15 to-teal-500/15 dark:from-emerald-950/60 dark:to-teal-950/60',
  },
];

const WHY_CARDS = [
  {
    title: '100% Browser-First',
    desc: '14 of 17 tools run entirely on your device. Your documents never leave your browser.',
    tone: 'bg-rose-50/80 border-rose-200/70 text-rose-700 dark:bg-rose-950/30 dark:border-rose-900/50 dark:text-rose-300',
    icon: (
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
    ),
  },
  {
    title: 'Zero-Retention Server',
    desc: 'Server tools (Compress, Protect, Unlock) delete uploaded files immediately after streaming.',
    tone: 'bg-amber-50/80 border-amber-200/70 text-amber-700 dark:bg-amber-950/30 dark:border-amber-900/50 dark:text-amber-300',
    icon: (
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
    ),
  },
  {
    title: 'Target-Size Compression',
    desc: 'Specify an exact KB or MB limit and let PageSmith automatically tune DPI and quality.',
    tone: 'bg-emerald-50/80 border-emerald-200/70 text-emerald-700 dark:bg-emerald-950/30 dark:border-emerald-900/50 dark:text-emerald-300',
    icon: (
      <>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="4" />
      </>
    ),
  },
  {
    title: 'No Sign-Up Required',
    desc: 'No accounts, no paywalls, no watermarks. Pick a tool and start working right away.',
    tone: 'bg-sky-50/80 border-sky-200/70 text-sky-700 dark:bg-sky-950/30 dark:border-sky-900/50 dark:text-sky-300',
    icon: (
      <path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" />
    ),
  },
  {
    title: 'AES-256 Encryption',
    desc: 'Lock and unlock PDFs with industry-standard 256-bit AES encryption powered by qpdf.',
    tone: 'bg-violet-50/80 border-violet-200/70 text-violet-700 dark:bg-violet-950/30 dark:border-violet-900/50 dark:text-violet-300',
    icon: (
      <>
        <rect x="3" y="11" width="18" height="11" rx="2" />
        <path d="M7 11V7a5 5 0 0110 0v4" />
      </>
    ),
  },
  {
    title: 'Built for Dark & Light',
    desc: 'Crisp, responsive interface that adapts seamlessly to your system theme on any screen.',
    tone: 'bg-teal-50/80 border-teal-200/70 text-teal-700 dark:bg-teal-950/30 dark:border-teal-900/50 dark:text-teal-300',
    icon: (
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
    ),
  },
];

export default function Home() {
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');

  useEffect(() => {
    updateDocumentSeo();
  }, []);

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TOOLS.filter((tool) => {
      const matchesCategory = category === 'all' || tool.category === category;
      const matchesQuery =
        !q ||
        tool.name.toLowerCase().includes(q) ||
        tool.desc.toLowerCase().includes(q) ||
        tool.category.toLowerCase().includes(q);
      return matchesCategory && matchesQuery;
    });
  }, [category, query]);

  return (
    <div>
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-200/80 bg-white dark:border-slate-800/80 dark:bg-slate-950">
        {/* Subtle grid backdrop */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,#e2e8f080_1px,transparent_1px),linear-gradient(to_bottom,#e2e8f080_1px,transparent_1px)] bg-[size:40px_40px] opacity-40 dark:bg-[linear-gradient(to_right,#1e293b80_1px,transparent_1px),linear-gradient(to_bottom,#1e293b80_1px,transparent_1px)] dark:opacity-50"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 right-0 h-96 w-96 rounded-full bg-violet-400/20 blur-3xl dark:bg-violet-600/15"
        />

        <div className="relative mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-4 py-14 sm:px-6 lg:grid-cols-12 lg:py-20">
          <div className="lg:col-span-6">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-200 bg-violet-50 px-3 py-1 text-xs font-semibold text-violet-700 dark:border-violet-800/70 dark:bg-violet-950/50 dark:text-violet-300">
              17 Free PDF Tools • Privacy-First
            </span>
            <h1 className="mt-4 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-5xl sm:leading-[1.12] dark:text-white">
              Simplify Your PDF Tasks with{' '}
              <span className="text-violet-600 dark:text-violet-400">PageSmith</span>
            </h1>
            <p className="mt-4 max-w-xl text-base text-slate-600 dark:text-slate-400">
              All the tools you&apos;ll need to be more productive and work smarter with documents —
              merge, split, compress to target size, sign, redact, and OCR right in your browser.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <a
                href="#all-tools"
                className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-violet-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
              >
                Explore all PDF Tools
                <span aria-hidden="true">&rarr;</span>
              </a>
              <Link
                to="/compress"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 shadow-sm transition hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                Compress a PDF
              </Link>
            </div>
          </div>

          {/* Interactive-style Editor Mockup */}
          <div className="lg:col-span-6">
            <div className="relative mx-auto max-w-md rounded-3xl border border-violet-200/70 bg-gradient-to-br from-violet-100/80 via-indigo-50/70 to-white p-5 shadow-lg dark:border-violet-900/50 dark:from-violet-950/50 dark:via-slate-900 dark:to-slate-900">
              {/* Floating Toolbar */}
              <div className="mx-auto mb-4 flex w-fit items-center gap-2 rounded-xl border border-slate-200/90 bg-white px-3 py-2 shadow-sm dark:border-slate-700 dark:bg-slate-800">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-violet-600 text-[10px] font-bold text-white">
                  PS
                </span>
                <span className="h-4 w-px bg-slate-200 dark:bg-slate-700" />
                <div className="flex items-center gap-2 text-slate-500 dark:text-slate-300">
                  <span className="rounded bg-violet-50 px-1.5 py-0.5 text-[11px] font-bold text-violet-700 dark:bg-violet-950 dark:text-violet-300">
                    T
                  </span>
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.232 5.232l3.536 3.536M9 13l6.586-6.586a2 2 0 112.828 2.828L11.828 15.828a2 2 0 01-1.414.586H7v-3.414a2 2 0 01.586-1.414z" />
                  </svg>
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <rect x="4" y="4" width="16" height="16" rx="2" />
                  </svg>
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4 14h6v6M20 10h-6V4" />
                  </svg>
                </div>
              </div>

              {/* Document Canvas */}
              <div className="relative rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-950">
                <div className="flex items-start gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                    <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                      <rect x="3" y="4" width="18" height="16" rx="2" />
                      <circle cx="8.5" cy="9.5" r="1.5" />
                      <path d="M21 16l-5-5L5 20" />
                    </svg>
                  </div>
                  <div className="flex-1 space-y-2 pt-1">
                    <div className="h-2.5 w-3/4 rounded-full bg-slate-200 dark:bg-slate-800" />
                    <div className="h-2.5 w-1/2 rounded-full bg-slate-100 dark:bg-slate-800/70" />
                  </div>
                </div>

                <div className="mt-4 space-y-2">
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800/80" />
                  <div className="h-2 w-11/12 rounded-full bg-slate-100 dark:bg-slate-800/80" />
                  <div className="h-2 w-4/5 rounded-full bg-slate-100 dark:bg-slate-800/80" />
                </div>

                <div className="mt-5 flex items-end justify-between">
                  <span className="rounded-md bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    Local &amp; Private
                  </span>
                  <div className="rounded-lg border border-dashed border-violet-300 bg-violet-50/60 px-3 py-1.5 dark:border-violet-700 dark:bg-violet-950/40">
                    <svg className="h-5 w-16 text-violet-700 dark:text-violet-300" fill="none" viewBox="0 0 80 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4 18c8-10 12-12 14-8s-4 10 2 8 10-12 14-10 2 10 8 8 12-8 18-6 10 6 16 2" />
                    </svg>
                  </div>
                </div>
              </div>

              {/* Floating Tool Badges */}
              <div className="mt-4 flex items-center justify-between px-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-red-600 text-white shadow-md">
                  <ToolIcon id="compress" className="h-4 w-4" />
                </span>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-md">
                  <ToolIcon id="img2pdf" className="h-4 w-4" />
                </span>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-md">
                  <ToolIcon id="protect" className="h-4 w-4" />
                </span>
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500 text-white shadow-md">
                  <ToolIcon id="merge" className="h-4 w-4" />
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Most Popular / All PDF Tools Section */}
      <section id="all-tools" className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
            Most Popular <span className="text-violet-600 dark:text-violet-400">PDF Tools</span>
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Search or filter by category. Client-side tools keep your files on your device.
          </p>

          <div className="relative mt-6">
            <label htmlFor="tool-search" className="sr-only">
              Search PDF tools
            </label>
            <svg
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
            </svg>
            <input
              id="tool-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tools (e.g. merge, compress, redact, OCR)..."
              className="w-full rounded-xl border border-slate-300 bg-white py-3 pl-10 pr-4 text-sm shadow-sm transition placeholder:text-slate-400 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {CATEGORIES.map((cat) => {
              const active = category === cat.key;
              return (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => setCategory(cat.key)}
                  className={`rounded-full px-4 py-1.5 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                    active
                      ? 'bg-violet-600 text-white shadow-sm dark:bg-violet-500'
                      : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-800'
                  }`}
                >
                  {cat.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-10">
          {filteredTools.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
              No tools match &ldquo;{query}&rdquo;.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {filteredTools.map((tool) => (
                <Link
                  key={tool.id}
                  to={tool.path}
                  className="group relative flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-violet-300 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-violet-700"
                >
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 top-0 h-1"
                    style={{ backgroundColor: tool.accent }}
                  />
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-white shadow-sm"
                        style={{ backgroundColor: tool.accent }}
                      >
                        <ToolIcon id={tool.id} className="h-5 w-5" />
                      </span>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium capitalize text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {tool.server ? 'Server' : 'Browser'}
                      </span>
                    </div>
                    <h3 className="mt-4 text-base font-bold text-slate-900 group-hover:text-violet-600 dark:text-white dark:group-hover:text-violet-400">
                      {tool.name}
                    </h3>
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{tool.desc}</p>
                  </div>

                  <div className="mt-4 flex items-center justify-between text-xs font-medium text-slate-400">
                    <span className="capitalize">{tool.category}</span>
                    <span className="transition-transform group-hover:translate-x-0.5">Open &rarr;</span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Feature Showcase: Keep Your Simple Tasks Simple */}
      <section className="border-t border-slate-200/80 bg-slate-50/70 py-14 dark:border-slate-800/80 dark:bg-slate-900/40">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
              Keep Your Simple <span className="text-violet-600 dark:text-violet-400">Tasks Simple</span>
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Focused workflows designed to get documents done without clutter.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
            {FEATURE_CARDS.map((card) => (
              <div
                key={card.title}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className={`mb-5 rounded-xl bg-gradient-to-br ${card.accent} p-4`}>
                  <span className="inline-block rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-slate-800 shadow-sm dark:bg-slate-900/90 dark:text-slate-200">
                    {card.badge}
                  </span>
                  <div className="mt-3 space-y-1.5">
                    <div className="h-2 w-2/3 rounded-full bg-white/80 dark:bg-slate-800/80" />
                    <div className="h-2 w-1/2 rounded-full bg-white/60 dark:bg-slate-800/60" />
                  </div>
                </div>

                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">{card.title}</h3>
                  <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">{card.desc}</p>
                  <Link
                    to={card.to}
                    className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-violet-600 hover:underline dark:text-violet-400"
                  >
                    {card.cta} <span aria-hidden="true">&rarr;</span>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Why Choose PageSmith? */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:px-6">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
            Why Choose <span className="text-violet-600 dark:text-violet-400">PageSmith?</span>
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Fast, transparent, and built with privacy at the core.
          </p>
        </div>

        <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {WHY_CARDS.map((item) => (
            <div
              key={item.title}
              className={`rounded-2xl border p-5 transition ${item.tone}`}
            >
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/80 shadow-sm dark:bg-slate-900/80">
                <svg
                  className="h-5 w-5"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                >
                  {item.icon}
                </svg>
              </div>
              <h3 className="mt-3.5 text-sm font-bold text-slate-900 dark:text-white">
                {item.title}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {item.desc}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
