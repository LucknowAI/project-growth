import React from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/hanken-grotesk';
import './styles.css';
import { App } from './App.jsx';

class Boundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error) { console.error(error); }

  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="center"><div className="empty"><h2>This page stopped working</h2><p>Your campaign is not affected.</p><button type="button" className="button" onClick={() => window.location.reload()}>Reload</button></div></main>;
  }
}

createRoot(document.getElementById('root')).render(<Boundary><App /></Boundary>);
