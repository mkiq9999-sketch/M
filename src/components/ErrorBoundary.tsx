import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'حدث خطأ غير متوقع في واجهة التطبيق.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="flex min-h-screen items-center justify-center bg-canvas p-6 text-ink"
        >
          <div className="card-surface w-full max-w-lg p-8 text-center">
            <span className="icon-badge-ac2 mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl">
              <AlertTriangle className="h-7 w-7" />
            </span>
            <h1 className="text-[22px] font-bold text-ink">
              حدث خطأ غير متوقع
            </h1>
            <p className="mt-2 text-[15px] leading-relaxed text-ink-muted">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="primary-action mx-auto mt-6 inline-flex h-12 items-center gap-2 px-6 text-[16px] font-bold"
            >
              <RotateCcw className="h-5 w-5" />
              <span>إعادة تحميل الواجهة</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
