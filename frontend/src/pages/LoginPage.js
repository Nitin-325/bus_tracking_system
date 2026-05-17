import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import '../styles/global.css';

const ADMIN_PASSKEY = process.env.REACT_APP_ADMIN_PASSKEY || '3220051532005';

// ── Route stops — exact names matching backend seed / Stop table ───────────────
// These names are stored as-is in user.busStop and matched exactly on the dashboard.
const ROUTE_STOPS = [
  { name: 'SSBT Bambhori',              lat: 21.0083, lng: 75.5291 },
  { name: 'Pimprala',                   lat: 21.0101, lng: 75.5480 },
  { name: 'Mehrun',                     lat: 21.0095, lng: 75.5540 },
  { name: 'Ajintha Chowk',              lat: 21.0118, lng: 75.5598 },
  { name: 'Jalgaon Railway Station',    lat: 21.0180, lng: 75.5633 },
  { name: 'Central Bus Stand',          lat: 21.0041, lng: 75.5620 },
  { name: 'Phule Market',               lat: 21.0076, lng: 75.5626 },
  { name: 'Tower Chowk',                lat: 21.0068, lng: 75.5610 },
  { name: 'Ganesh Colony',              lat: 21.0055, lng: 75.5640 },
  { name: 'Zilha Peth',                 lat: 21.0030, lng: 75.5643 },
  { name: 'Navi Peth',                  lat: 21.0020, lng: 75.5632 },
  { name: 'Baliram Peth',               lat: 21.0010, lng: 75.5638 },
  { name: 'Civil Hospital',             lat: 21.0148, lng: 75.5670 },
  { name: 'Shahunagarr',                lat: 21.0110, lng: 75.5655 },
  { name: 'Ayodhya Nagar',              lat: 21.0130, lng: 75.5680 },
  { name: 'MJ College',                 lat: 21.0090, lng: 75.5726 },
  { name: 'GH Raisoni Institute',       lat: 21.0062, lng: 75.5745 },
  { name: 'Government Polytechnic',     lat: 21.0068, lng: 75.5760 },
  { name: 'Gandhi Research Foundation', lat: 20.9990, lng: 75.5700 },
  { name: 'Bahinabai Chaudhari Garden', lat: 21.0038, lng: 75.5650 },
  { name: 'Sagar Park Ring Road',       lat: 21.0108, lng: 75.5555 },
];

const AuthCard = ({ children, title, subtitle }) => (
  <div style={{ minHeight: '100vh', background: 'var(--bg-primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
    <div style={{ width: '100%', maxWidth: 460 }}>
      <div style={{ textAlign: 'center', marginBottom: 28 }}>
        <div style={{ width: 60, height: 60, background: 'var(--accent)', borderRadius: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 30, margin: '0 auto 14px', boxShadow: '0 8px 24px rgba(59,130,246,0.35)' }}>🚌</div>
        <h1 style={{ fontSize: 26, fontWeight: 800, letterSpacing: '-0.02em' }}>SSBT BusTrack</h1>
        <p style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 2 }}>SSBT's COET Bus Tracking System</p>
      </div>
      <div className="card" style={{ padding: 32 }}>
        <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 4 }}>{title}</h2>
        <p style={{ color: 'var(--text-secondary)', fontSize: 13, marginBottom: 24 }}>{subtitle}</p>
        {children}
      </div>
    </div>
  </div>
);

// ── Login ─────────────────────────────────────────────────────────────────────
export const LoginPage = () => {
  const [form, setForm] = useState({ email: '', password: '', role: 'student', passkey: '' });
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  const handleChange = (e) => setForm(f => ({ ...f, [e.target.name]: e.target.value }));
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (form.role === 'admin') {
      if (!form.passkey) return toast.error('Please enter the admin passkey');
      if (form.passkey.replace(/\s/g, '') !== ADMIN_PASSKEY) return toast.error('Invalid admin passkey');
    } else {
      if (!form.email || !form.password) return toast.error('Please fill all fields');
    }
    setLoading(true);
    try {
      const user = await login(form);
      toast.success('Welcome back, ' + user.name + '!');
      navigate('/');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Login failed');
    } finally { setLoading(false); }
  };
  return (
    <AuthCard title="Sign In" subtitle="Enter your credentials to access the system">
      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label className="form-label">Sign in as</label>
          <select className="form-input form-select" name="role" value={form.role} onChange={handleChange}>
            <option value="student">🎓 Student</option>
            <option value="driver">🚌 Driver</option>
            <option value="admin">🔐 Admin</option>
          </select>
        </div>
        {form.role !== 'admin' && (
          <>
            <div className="form-group"><label className="form-label">Email Address</label>
              <input className="form-input" type="email" name="email" value={form.email} onChange={handleChange} placeholder="you@ssbt.edu.in" autoComplete="email" />
            </div>
            <div className="form-group"><label className="form-label">Password</label>
              <input className="form-input" type="password" name="password" value={form.password} onChange={handleChange} placeholder="••••••••" autoComplete="current-password" />
            </div>
          </>
        )}
        {form.role === 'admin' && (
          <div className="form-group"><label className="form-label">Admin Passkey</label>
            <input className="form-input" type="password" name="passkey" value={form.passkey} onChange={handleChange} placeholder="Enter admin passkey" autoComplete="off" />
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>Admin access requires the 13-digit passkey.</p>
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

// ── Register ──────────────────────────────────────────────────────────────────
export const RegisterPage = () => {
  const [form, setForm] = useState({
    name: '', email: '', password: '', confirmPassword: '',
    role: 'student', phone: '', studentId: '',
    busStop: '',         // exact stop name — e.g. "Mehrun"
    homeLocationLat: '', // latitude of chosen stop
    homeLocationLng: '', // longitude of chosen stop
    passkey: '',
  });
  const [loading, setLoading] = useState(false);
  const [step, setStep] = useState(1);
  const { register } = useAuth();
  const navigate = useNavigate();

  const handleChange = (e) => setForm(f => ({ ...f, [e.target.name]: e.target.value }));

  // Single dropdown handler — stores exact name + coords
  const handleStopChange = (e) => {
    const name = e.target.value;
    const stop = ROUTE_STOPS.find(s => s.name === name);
    setForm(f => ({
      ...f,
      busStop: name,
      homeLocationLat: stop ? stop.lat : '',
      homeLocationLng: stop ? stop.lng : '',
    }));
  };

  const step1Valid = form.name && form.email && form.password &&
    form.password === form.confirmPassword && form.password.length >= 8;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.name || !form.email || !form.password) return toast.error('Fill all required fields');
    if (form.password.length < 8) return toast.error('Password must be at least 8 characters');
    if (form.password !== form.confirmPassword) return toast.error('Passwords do not match');
    if (form.role === 'student' && !form.busStop) return toast.error('Please select your home stop');
    if (form.role === 'admin') {
      if (!form.passkey) return toast.error('Enter admin passkey');
      if (form.passkey.replace(/\s/g, '') !== ADMIN_PASSKEY) return toast.error('Invalid admin passkey');
    }
    setLoading(true);
    try {
      const { confirmPassword, ...payload } = form;
      const user = await register(payload);
      toast.success('Account created! Welcome, ' + user.name);
      navigate('/');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Registration failed');
    } finally { setLoading(false); }
  };

  const selectedStop = ROUTE_STOPS.find(s => s.name === form.busStop);

  return (
    <AuthCard title="Create Account" subtitle="Register to track your college bus">
      <form onSubmit={handleSubmit}>

        {/* Role selector */}
        <div className="form-group">
          <label className="form-label">Register as</label>
          <div style={{ display: 'flex', gap: 8 }}>
            {['student', 'driver', 'admin'].map(r => (
              <button key={r} type="button"
                onClick={() => { setForm(f => ({ ...f, role: r })); setStep(1); }}
                style={{ flex: 1, padding: '10px 0', borderRadius: 10, border: '2px solid ' + (form.role === r ? 'var(--accent)' : 'var(--border)'), background: form.role === r ? 'rgba(59,130,246,0.12)' : 'transparent', color: form.role === r ? 'var(--accent)' : 'var(--text-secondary)', fontWeight: 600, fontSize: 12, cursor: 'pointer', transition: 'all 0.2s' }}>
                {r === 'student' ? '🎓' : r === 'driver' ? '🚌' : '🔐'} {r.charAt(0).toUpperCase() + r.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {/* Step bar */}
        {form.role === 'student' && (
          <div style={{ display: 'flex', gap: 6, marginBottom: 20, alignItems: 'center' }}>
            {[1, 2].map(s => <div key={s} style={{ flex: 1, height: 4, borderRadius: 2, background: step >= s ? 'var(--accent)' : 'var(--border)', transition: 'background 0.3s' }} />)}
            <div style={{ fontSize: 11, color: 'var(--text-muted)', marginLeft: 8, whiteSpace: 'nowrap' }}>Step {step}/2</div>
          </div>
        )}

        {/* STEP 1 — Personal info */}
        {(form.role !== 'student' || step === 1) && (
          <>
            <div className="form-group"><label className="form-label">Full Name *</label>
              <input className="form-input" name="name" value={form.name} onChange={handleChange} placeholder="Rahul Sharma" />
            </div>
            <div className="form-group"><label className="form-label">Email Address *</label>
              <input className="form-input" type="email" name="email" value={form.email} onChange={handleChange} placeholder="you@ssbt.edu.in" />
            </div>
            <div className="form-group"><label className="form-label">Password *</label>
              <input className="form-input" type="password" name="password" value={form.password} onChange={handleChange} placeholder="Minimum 8 characters" />
            </div>
            <div className="form-group"><label className="form-label">Confirm Password *</label>
              <input className="form-input" type="password" name="confirmPassword" value={form.confirmPassword} onChange={handleChange} placeholder="Repeat your password" />
            </div>
            {form.role !== 'admin' && (
              <div className="form-group"><label className="form-label">Phone</label>
                <input className="form-input" name="phone" value={form.phone} onChange={handleChange} placeholder="+91-9876543210" />
              </div>
            )}
            {form.role === 'student' && (
              <div className="form-group"><label className="form-label">Student ID</label>
                <input className="form-input" name="studentId" value={form.studentId} onChange={handleChange} placeholder="CS2021001" />
              </div>
            )}
            {form.role === 'admin' && (
              <div className="form-group"><label className="form-label">Admin Passkey *</label>
                <input className="form-input" type="password" name="passkey" value={form.passkey} onChange={handleChange} placeholder="Enter admin passkey" />
              </div>
            )}
            {form.role === 'student' ? (
              <button type="button" className="btn btn-primary btn-full btn-lg" disabled={!step1Valid} onClick={() => setStep(2)} style={{ marginTop: 8 }}>
                Next: Select Your Home Stop →
              </button>
            ) : (
              <button className="btn btn-primary btn-full btn-lg" type="submit" disabled={loading} style={{ marginTop: 8 }}>
                {loading ? 'Creating account...' : 'Create Account →'}
              </button>
            )}
          </>
        )}

        {/* STEP 2 — Home stop (students only) */}
        {form.role === 'student' && step === 2 && (
          <>
            <div style={{ marginBottom: 18 }}>
              <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>📍 Select Your Home Bus Stop</div>
              <p style={{ color: 'var(--text-secondary)', fontSize: 13, lineHeight: 1.55 }}>
                Choose the stop <strong>nearest to your home</strong>. This exact stop name
                will appear in your Student Panel as your pickup location.
              </p>
            </div>

            {/* ── Single dropdown — the only UI needed ── */}
            <div className="form-group">
              <label className="form-label">Home Stop *</label>
              <select
                className="form-input form-select"
                value={form.busStop}
                onChange={handleStopChange}
                style={{ fontSize: 14, paddingTop: 10, paddingBottom: 10 }}
              >
                <option value="">— Select the stop nearest to your home —</option>
                {ROUTE_STOPS.map(stop => (
                  <option key={stop.name} value={stop.name}>🚏  {stop.name}</option>
                ))}
              </select>
            </div>

            {/* Selected stop confirmation card */}
            {selectedStop && (
              <div style={{
                background: 'linear-gradient(135deg, rgba(34,197,94,0.1), rgba(59,130,246,0.07))',
                border: '1px solid rgba(34,197,94,0.35)',
                borderRadius: 12, padding: '14px 16px', marginBottom: 14,
                display: 'flex', alignItems: 'center', gap: 12,
              }}>
                <div style={{ width: 40, height: 40, borderRadius: 10, background: 'rgba(34,197,94,0.18)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, flexShrink: 0 }}>📍</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 2 }}>Your Pickup Point</div>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>{selectedStop.name}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>
                    {selectedStop.lat.toFixed(4)}°N · {selectedStop.lng.toFixed(4)}°E
                  </div>
                </div>
                <span style={{ fontSize: 11, fontWeight: 700, color: '#22c55e', background: 'rgba(34,197,94,0.15)', padding: '4px 10px', borderRadius: 20, flexShrink: 0 }}>✓ Selected</span>
              </div>
            )}

            {/* Info tip */}
            <div style={{ background: 'rgba(59,130,246,0.06)', border: '1px solid rgba(59,130,246,0.15)', borderRadius: 10, padding: '10px 14px', marginBottom: 18, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              ℹ️ This stop will show on your <strong>Student Panel</strong> under
              "Your Home Stop / Pickup Point" and will be highlighted on the live route map.
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-ghost" onClick={() => setStep(1)} style={{ flex: '0 0 auto' }}>← Back</button>
              <button className="btn btn-primary btn-full btn-lg" type="submit" disabled={loading || !form.busStop}>
                {loading ? 'Creating account...' : 'Create Account →'}
              </button>
            </div>
          </>
        )}
      </form>
      <p style={{ textAlign: 'center', marginTop: 20, fontSize: 13, color: 'var(--text-secondary)' }}>
        Already have an account? <Link to="/login" style={{ color: 'var(--accent)', fontWeight: 600 }}>Sign in</Link>
      </p>
    </AuthCard>
  );
};

export default LoginPage;
