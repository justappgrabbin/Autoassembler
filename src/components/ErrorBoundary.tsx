import React from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';
import { clearWorkspaceSnapshot } from '../utils/workspacePersistence';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  clearing: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      clearing: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('AutoMind Studio runtime crash caught by ErrorBoundary:', error, info);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleClearAndRestart = async () => {
    this.setState({ clearing: true });
    try {
      await clearWorkspaceSnapshot();
    } catch {
      // Ignore cleanup errors
    } finally {
      window.location.reload();
    }
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm space-y-5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-700">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-semibold text-slate-900">
                AutoMind Studio ran into an error
              </h1>
              <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                A large project file or saved workspace state interrupted rendering. Your saved App
                Gallery items remain safe.
              </p>
            </div>
          </div>

          {this.state.errorMessage && (
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 font-mono text-xs text-red-800 break-words">
              {this.state.errorMessage}
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              disabled={this.state.clearing}
              onClick={this.handleReload}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              <RefreshCw className="h-4 w-4" />
              Reload App
            </button>
            <button
              type="button"
              disabled={this.state.clearing}
              onClick={this.handleClearAndRestart}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-md border border-red-300 bg-red-50 px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              {this.state.clearing
                ? 'Clearing Active Workspace...'
                : 'Clear Active Workspace & Restart Fresh'}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
