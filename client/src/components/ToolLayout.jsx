import { Link } from 'react-router-dom';

export default function ToolLayout({ tool, title, description, options, children }) {
  const heading = title || tool?.name || 'Tool';
  const subheading = description || tool?.desc || '';
  const isServer = Boolean(tool?.server);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            to="/"
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            &larr; All tools
          </Link>
          <div className="mt-2 flex items-center gap-3">
            {tool?.accent && (
              <span
                aria-hidden="true"
                className="h-6 w-1.5 rounded-full"
                style={{ backgroundColor: tool.accent }}
              />
            )}
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
              {heading}
            </h1>
          </div>
          {subheading && (
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">{subheading}</p>
          )}
        </div>

        <span
          className={`rounded-full px-3 py-1 text-xs font-medium ${
            isServer
              ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-900'
              : 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-900'
          }`}
        >
          {isServer
            ? 'Uploaded files are deleted right after processing'
            : 'Processed locally in your browser'}
        </span>
      </div>

      {options ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="lg:col-span-8">{children}</div>
          <aside className="lg:col-span-4">
            <div className="sticky top-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              {options}
            </div>
          </aside>
        </div>
      ) : (
        <div>{children}</div>
      )}
    </div>
  );
}
