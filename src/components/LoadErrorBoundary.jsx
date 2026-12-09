import { Component } from 'react';
import { RefreshCw } from 'lucide-react';

export default class LoadErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section role="alert" className="p-6 text-center text-stone-700">
        <p>{this.props.message || '頁面載入失敗，請重新載入。'}</p>
        <p className="mt-2 text-sm">原有專案資料不會被清除。</p>
        <button type="button" onClick={() => window.location.reload()}
          className="mt-4 inline-flex items-center gap-2 rounded border border-stone-300 bg-white px-4 py-2">
          <RefreshCw size={16} aria-hidden="true" />重新載入
        </button>
      </section>
    );
  }
}
