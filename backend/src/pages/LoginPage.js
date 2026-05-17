import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import '../styles/global.css';

// Must match the passkey in auth.controller.js / ADMIN_PASSKEY env var
const ADMIN_PASSKEY = process.env.REACT_APP_ADMIN_PASSKEY || '3220051532005';

const AuthCard = ({ children, title, subtitle }) => (
  <div style={{ minHeight: '100vh', background: 'var(--bg-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
    <div style={{ width: '100%', maxWidth: 420 }}>
      <div style={{ textAlign: 'center', marginBottom: 32 }}>
        <div style={{ width: 56, height: 56, background: 'var(--accent)', borderRadius: 16, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 28, margin: '0 auto 16px' }}>🚌</div>
        <h1 style={{ fontSize: 24, fontWeight: 800, letterSpacing: '-0.02em' }}>BusTrack</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 2 }}>College Bus Tracking System</p>
      </div>
      <div className="card" style={{ padding: 32 }}>
        <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 4 }}>{title}</h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: 13, marginBottom: 24 }}>{subtitle}</p>
        {children}
      </div>
    </div>
  </div>
);

export const LoginPage = () => {
  const [form, setForm] = useState({ email: '', password: '', role: 'student', passkey: '' });
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Client-side validation before hitting the server
    if (form.role === 'admin') {
      if (!form.passkey) return toast.error('Please enter the admin passkey');
      if (form.passkey.replace(/\s/g, '') !== ADMIN_PASSKEY) {
        return toast.error('Invalid admin passkey');
      }
    } else {
      if (!form.email || !form.password) return toast.error('Please fill all fields');
    }

    setLoading(true);
    try {
      const user = await login(form);
      toast.success(`Welcome back, ${user.name}!`);
      navigate('/');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard title="Sign In" subtitle="Enter your credentials to access the system">
      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label className="form-label">Sign in as</label>
          <select className="form-input form-select" name="role" value={form.role} onChange={handleChange}>
            <option value="student">Student</option>
            <option value="driver">Driver</option>
            <option value="admin">Admin</option>
          </select>
        </div>

        {form.role !== 'admin' && (
          <>
            <div className="form-group">
              <label className="form-label">Email Address</label>
              <input className="form-input" type="email" name="email" value={form.email} onChange={handleChange} placeholder="you@college.edu" autoComplete="email" />
            </div>
            <div className="form-group">
              <label className="form-label">Password</label>
              <input className="form-input" type="password" name="password" value={form.password} onChange={handleChange} placeholder="••••••••" autoComplete="current-password" />
            </div>
          </>
        )}

        {form.role === 'admin' && (
          <div className="form-group">
            <label className="form-label">Admin Passkey</label>
            <input
              className="form-input"
              type="password"
              name="passkey"
              value={form.passkey}
              onChange={handleChange}
              placeholder="Enter admin passkey"
              autoComplete="off"
            />
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
              Admin access requires the 13-digit passkey.
            </p>
          </div>
        )}

        <button className="btn btn-primary btn-full btn-lg" type="submit" disabled={loading}>
          {loading ? 'Signing in...' : 'Sign In →'}
        </button>
      </form>
      <p style={{ textAlign: 'center', marginTop: 20, fontSize: 13, color: 'var(--text-secondary)' }}>
        Don't have an account? <Link to="/register" style={{ color: 'var(--accent)', fontWeight: 600 }}>Register</Link>
      </p>
    </AuthCard>
  );
};


export const RegisterPage = () => {
  const [form, setForm] = useState({
    name: '', email: '', password: '', confirmPassword: '',
    role: 'student', phone: '', studentId: '', busStop: '',
    nearStop: '', passkey: '',
  });
  const [loading, setLoading]   = useState(false);
  const [routes,  setRoutes]    = useState([]);
  const [stops,   setStops]     = useState([]);
  const { register } = useAuth();
  const navigate = useNavigate();

  // Fetch all routes (and their stops) so we can build stop dropdowns
  useEffect(() => {
    fetch('/api/routes')
      .then(r => r.json())
      .then(data => {
        const allRoutes = data?.data?.routes || [];
        setRoutes(allRoutes);
        // Flatten all unique stop names across routes
        const seen = new Set();
        const flat = [];
        allRoutes.forEach(route => {
          const routeStops = Array.isArray(route.stops)
            ? route.stops
            : (() => { try { return JSON.parse(route.stops); } catch { return []; } })();
          routeStops.forEach(s => {
            if (s.name && !seen.has(s.name)) { seen.add(s.name); flat.push(s.name); }
          });
        });
        setStops(flat.sort());
      })
      .catch(() => {}); // silently ignore if not logged in yet
  }, []);

  const handleChange = (e) => setForm((f) => ({ ...f, [e.target.name]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name || !form.email || !form.password) return toast.error('Fill all required fields');
    if (form.password.length < 8) return toast.error('Password must be at least 8 characters');
    if (form.password !== form.confirmPassword) return toast.error('Passwords do not match');

    if (form.role === 'admin') {
      if (!form.passkey) return toast.error('Enter admin passkey');
      if (form.passkey.replace(/\s/g, '') !== ADMIN_PASSKEY) {
        return toast.error('Invalid admin passkey');
      }
    }

    setLoading(true);
    try {
      const { confirmPassword, nearStop, ...payload } = form;
      // Combine busStop + nearStop into one field if nearStop is set
      if (nearStop) payload.nearStop = nearStop;
      const user = await register(payload);
      toast.success(`Account created! Welcome, ${user.name}`);
      navigate('/');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard title="Create Account" subtitle="Register to track your college bus">
      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label className="form-label">Full Name *</label>
          <input className="form-input" name="name" value={form.name} onChange={handleChange} placeholder="Rahul Sharma" />
        </div>
        <div className="form-group">
          <label className="form-label">Email Address *</label>
          <input className="form-input" type="email" name="email" value={form.email} onChange={handleChange} placeholder="you@college.edu" />
        </div>
        <div className="form-group">
          <label className="form-label">Password *</label>
          <input className="form-input" type="password" name="password" value={form.password} onChange={handleChange} placeholder="Minimum 8 characters" />
        </div>
        <div className="form-group">
          <label className="form-label">Confirm Password *</label>
          <input className="form-input" type="password" name="confirmPassword" value={form.confirmPassword} onChange={handleChange} placeholder="Repeat your password" />
        </div>

        <div className="grid-2" style={{ marginBottom: 0 }}>
          <div className="form-group">
            <label className="form-label">Role</label>
            <select className="form-input form-select" name="role" value={form.role} onChange={handleChange}>
              <option value="student">Student</option>
              <option value="driver">Driver</option>
              <option value="admin">Admin</option>
            </select>
          </div>
          {form.role !== 'admin' && (
            <div className="form-group">
              <label className="form-label">Phone</label>
              <input className="form-input" name="phone" value={form.phone} onChange={handleChange} placeholder="+91-9876543210" />
            </div>
          )}
        </div>

        {form.role === 'student' && (
          <>
            <div className="form-group">
              <label className="form-label">Student ID</label>
              <input className="form-input" name="studentId" value={form.studentId} onChange={handleChange} placeholder="CS2021001" />
            </div>

            {/* ── FIX: Bus Stop as dropdown populated from route stops ── */}
            <div className="form-group">
              <label className="form-label">Bus Stop (your boarding stop)</label>
              {stops.length > 0 ? (
                <select className="form-input form-select" name="busStop" value={form.busStop} onChange={handleChange}>
                  <option value="">— Select your bus stop —</option>
                  {stops.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              ) : (
                <input className="form-input" name="busStop" value={form.busStop} onChange={handleChange} placeholder="e.g. Nehru Chowk" />
              )}
            </div>

            {/* ── FIX: Near Stop dropdown — closest landmark/stop to your home ── */}
            <div className="form-group">
              <label className="form-label">Near Stop <span style={{ color: 'var(--text-muted)', fontSize: 12, fontWeight: 400 }}>(optional — stop closest to your home)</span></label>
              {stops.length > 0 ? (
                <select className="form-input form-select" name="nearStop" value={form.nearStop} onChange={handleChange}>
                  <option value="">— Select nearest stop to home —</option>
                  {stops.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              ) : (
                <input className="form-input" name="nearStop" value={form.nearStop} onChange={handleChange} placeholder="e.g. Bhadli Naka" />
              )}
            </div>
          </>
        )}

        {form.role === 'admin' && (
          <div className="form-group">
            <label className="form-label">Admin Passkey *</label>
            <input className="form-input" type="password" name="passkey" value={form.passkey} onChange={handleChange} placeholder="Enter admin passkey" />
          </div>
        )}

        <button className="btn btn-primary btn-full btn-lg" type="submit" disabled={loading} style={{ marginTop: 8 }}>
          {loading ? 'Creating account...' : 'Create Account →'}
        </button>
      </form>
      <p style={{ textAlign: 'center', marginTop: 20, fontSize: 13, color: 'var(--text-secondary)' }}>
        Already have an account? <Link to="/login" style={{ color: 'var(--accent)', fontWeight: 600 }}>Sign in</Link>
      </p>
    </AuthCard>
  );
};

export default LoginPage;
