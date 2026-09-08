import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error in PWA App:', error, errorInfo);
  }

  private handleReload = () => {
    // Clear potentially corrupted session storage or caches if needed
    window.location.reload();
  };

  private handleResetAll = async () => {
    try {
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        for (const reg of regs) {
          await reg.unregister();
        }
      }
    } catch (e) {
      console.warn(e);
    }
    window.location.href = window.location.origin + window.location.pathname;
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-6 text-center">
          <div className="w-16 h-16 bg-red-500/20 text-red-400 rounded-3xl flex items-center justify-center mb-4 border border-red-500/30">
            <AlertTriangle className="w-8 h-8" />
          </div>
          <h1 className="text-xl font-bold mb-2">アプリの起動で問題が発生しました</h1>
          <p className="text-xs text-slate-400 max-w-sm mb-4">
            一時的な通信環境または画面キャッシュの影響の可能性があります。
          </p>
          <div className="p-3 bg-slate-900 border border-slate-800 rounded-xl text-left max-w-sm w-full mb-6 overflow-auto text-[11px] font-mono text-red-300 max-h-32">
            {this.state.error?.message || 'Unknown error'}
          </div>
          <div className="flex flex-col gap-3 w-full max-w-xs">
            <button
              onClick={this.handleReload}
              className="w-full py-3 bg-blue-600 hover:bg-blue-500 text-white rounded-xl font-bold flex items-center justify-center gap-2 shadow-lg transition"
            >
              <RotateCcw className="w-4 h-4" />
              <span>再読み込みする</span>
            </button>
            <button
              onClick={this.handleResetAll}
              className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-medium transition"
            >
              キャッシュを初期化して再起動
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
