import { Suspense, lazy, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { TOOLS } from '../tools.config.js';
import { updateDocumentSeo } from '../lib/seo.js';

// Register all built tools at bundle time so Vite code-splits each tool automatically.
const toolModules = import.meta.glob('../tools/*Tool.jsx');

function toToolFilename(id) {
  return `${id.charAt(0).toUpperCase()}${id.slice(1)}Tool.jsx`;
}

function ComingSoon({ tool }) {
  return (
    <div className="mx-auto max-w-2xl px-4 py-16 text-center">
      <span
        className="inline-block rounded-full px-3 py-1 text-xs font-semibold uppercase tracking-wide text-white"
        style={{ backgroundColor: tool.accent }}
      >
        {tool.category}
      </span>
      <h1 className="mt-4 text-3xl font-extrabold text-slate-900 dark:text-white">{tool.name}</h1>
      <p className="mt-2 text-base text-slate-600 dark:text-slate-400">{tool.desc}</p>
      <div className="mt-8 rounded-2xl border border-dashed border-slate-300 bg-white p-8 dark:border-slate-700 dark:bg-slate-900">
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">Coming soon</p>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          This tool has not been implemented yet.
        </p>
        <Link
          to="/"
          className="mt-5 inline-block rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
        >
          &larr; All tools
        </Link>
      </div>
    </div>
  );
}

export default function ToolPage({ id }) {
  const tool = useMemo(() => TOOLS.find((t) => t.id === id), [id]);

  useEffect(() => {
    if (tool) {
      updateDocumentSeo(
        `${tool.name} — PageSmith`,
        `${tool.desc}. ${tool.server ? 'Uploaded files are deleted right after processing.' : 'Runs locally in your browser.'}`
      );
    }
  }, [tool]);

  const LazyTool = useMemo(() => {
    if (!tool) return null;
    const modulePath = `../tools/${toToolFilename(tool.id)}`;
    const loader = toolModules[modulePath];
    return loader ? lazy(loader) : null;
  }, [tool]);

  if (!tool) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="text-2xl font-bold">Unknown tool</h1>
        <Link to="/" className="mt-4 inline-block text-sm font-medium text-red-600 hover:underline">
          Return home
        </Link>
      </div>
    );
  }

  if (!LazyTool) {
    return <ComingSoon tool={tool} />;
  }

  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-4xl px-4 py-16 text-center text-sm text-slate-500 dark:text-slate-400">
          Loading {tool.name}...
        </div>
      }
    >
      <LazyTool tool={tool} />
    </Suspense>
  );
}
