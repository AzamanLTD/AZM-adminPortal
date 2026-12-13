import React from 'react';
import { AlertTriangle, RotateCcw } from '@/components/icons';
import { Button } from '@/components/forge';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[ErrorBoundary]', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="i-failed" style={{ minHeight: '60vh' }}>
          <span className="i-failed__icon" style={{ color: 'var(--stop)' }}>
            <AlertTriangle size={22} strokeWidth={1.75} aria-hidden />
          </span>
          <h2 className="i-failed__title" style={{ margin: 0 }}>Something went wrong</h2>
          <p className="i-failed__body" style={{ margin: 0, maxWidth: 440 }}>
            {this.state.error?.message || 'An unexpected error occurred while rendering this page.'}
          </p>
          <Button icon={RotateCcw} onClick={this.handleReset} style={{ marginTop: 8 }}>Try again</Button>
        </div>
      );
    }

    return this.props.children;
  }
}
