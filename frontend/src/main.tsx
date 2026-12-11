import React from 'react';
import ReactDOM from 'react-dom/client';
import 'maplibre-gl/dist/maplibre-gl.css';
import './styles.css';
import App from './App';

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: '100vh',
            background: '#0e181c',
            color: '#eef3f5',
            display: 'grid',
            placeItems: 'center',
            padding: 24,
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          <div
            style={{
              maxWidth: 620,
              background: '#132127',
              border: '1px solid #e76f51',
              borderRadius: 12,
              padding: 24,
            }}
          >
            <h2 style={{ marginTop: 0, color: '#f5cb5c' }}>Brunei Mobility Lab — Renderer Recovery</h2>
            <p style={{ color: '#cbd5e1', lineHeight: 1.5 }}>
              The UI hit an unexpected error in this browser:
            </p>
            <pre
              style={{
                background: '#0b1418',
                padding: 12,
                borderRadius: 8,
                overflowX: 'auto',
                color: '#fda4af',
                fontSize: 12,
              }}
            >
              {this.state.error.message}
            </pre>
            <button
              onClick={() => window.location.reload()}
              style={{
                background: '#2ec4b6',
                color: '#091316',
                border: 'none',
                borderRadius: 8,
                padding: '9px 16px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Reload Simulator
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <AppErrorBoundary>
    <App />
  </AppErrorBoundary>,
);
