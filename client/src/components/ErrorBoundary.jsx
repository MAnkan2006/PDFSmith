import { Component } from 'react';

function friendlyErrorMessage(error) {
  const msg = error?.message || '';
  if (error?.name === 'EncryptedPDFError' || error?.name === 'PasswordException' || /encrypt|password/i.test(msg)) {
    return 'This PDF appears to be password-protected. Please unlock it first using the Unlock PDF tool.';
  }
  if (/invalid pdf|corrupt|unexpected|parse|stream/i.test(msg)) {
    return 'This PDF could not be parsed and may be corrupted or malformed.';
  }
  if (/100\s*mb|file size|memory|allocation/i.test(msg)) {
    return 'The file is too large for browser memory. Try splitting or compressing it first.';
  }
  return msg || 'An unexpected error occurred while rendering this tool.';
}

// React requires a class component for componentDidCatch / getDerivedStateFromError.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="mx-auto max-w-xl px-4 py-16 text-center">
          <div className="rounded-2xl border border-red-200 bg-white p-8 shadow-sm dark:border-red-900/60 dark:bg-slate-900">
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Something went wrong
            </h1>
            <p className="mt-2 text-sm text-red-600 dark:text-red-400">
              {friendlyErrorMessage(this.state.error)}
            </p>
            <div className="mt-6 flex justify-center gap-3">
              <button
                type="button"
                onClick={() => this.setState({ error: null })}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-bold text-white hover:bg-red-700"
              >
                Try again
              </button>
              <a
                href="/"
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Back to home
              </a>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
