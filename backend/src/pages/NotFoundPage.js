import React from 'react';
import { Link } from 'react-router-dom';

const NotFoundPage = () => (
  <div style={{ minHeight: '100vh', background: 'var(--bg-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexDirection: 'column', gap: 16, textAlign: 'center' }}>
    <div style={{ fontSize: 64 }}>🚌</div>
    <h1 style={{ fontSize: 48, fontWeight: 800, color: 'var(--accent)' }}>404</h1>
    <p style={{ fontSize: 18, color: 'var(--text-secondary)' }}>This bus route doesn't exist.</p>
    <Link to="/" className="btn btn-primary" style={{ marginTop: 8 }}>Back to Dashboard</Link>
  </div>
);

export default NotFoundPage;
