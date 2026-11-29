import React from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let friendly = 'Something interrupted your private journal session.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed?.error) {
        if (parsed.error.toLowerCase().includes('permission')) {
          friendly =
            'Access was blocked by your vault security rules. Please make sure you are signed in with your verified Google account.';
        } else if (parsed.error.toLowerCase().includes('quota')) {
          friendly = 'Daily database quota has been reached. Please try again tomorrow.';
        } else {
          friendly = parsed.error;
        }
      }
    } catch {
      if (error.message) friendly = error.message;
    }
    return { hasError: true, message: friendly };
  }

  componentDidCatch(error: Error) {
    console.error('Waymark ErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F9F9F8] text-[#141413] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#E6E6E2] rounded-2xl p-8 space-y-5">
            <div className="w-11 h-11 rounded-xl bg-[#F9F9F8] border border-[#E6E6E2] flex items-center justify-center text-[#D9381E]">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-medium tracking-tight text-[#141413]">
                Session interrupted
              </h1>
              <p className="text-sm leading-relaxed text-[#5E5E5A]">{this.state.message}</p>
            </div>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#141413] text-white text-sm font-medium hover:bg-[#2A2A28] transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-4 h-4" />
              Reload Waymark
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
