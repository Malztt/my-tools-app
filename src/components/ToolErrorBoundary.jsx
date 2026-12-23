import React from 'react';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';

export default class ToolErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'เกิดข้อผิดพลาดที่ไม่คาดคิดภายในเครื่องมือนี้',
    };
  }

  componentDidCatch(error, info) {
    console.error(`[WorkTools:${this.props.toolId || 'tool'}] crashed:`, error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onResetTool?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="max-w-lg mx-auto my-12 bg-white rounded-2xl border border-red-200 shadow-sm p-6 text-center space-y-4 animate-fade-in">
        <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
          <AlertTriangle size={24} />
        </div>
        <div className="space-y-1">
          <h3 className="text-base font-bold text-gray-900">
            &ldquo;{this.props.toolLabel || 'แท็บนี้'}&rdquo; เกิดข้อผิดพลาด
          </h3>
          <p className="text-xs text-gray-500">
            กดรีเซ็ตเพื่อโหลดแท็บนี้ใหม่
          </p>
        </div>
        {this.state.errorMessage && (
          <pre className="p-3 rounded-xl bg-gray-50 border border-gray-200 text-[11px] font-mono text-red-700 text-left overflow-x-auto max-h-32 whitespace-pre-wrap">
            {this.state.errorMessage}
          </pre>
        )}
        <div className="flex items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={this.handleReset}
            className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm transition-colors"
          >
            <RotateCcw size={14} />
            <span>รีเซ็ตเครื่องมือนี้</span>
          </button>
          {this.props.onGoHome && (
            <button
              type="button"
              onClick={this.props.onGoHome}
              className="px-4 py-2 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-700 text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Home size={14} />
              <span>กลับหน้าหลัก</span>
            </button>
          )}
        </div>
      </div>
    );
  }
}
