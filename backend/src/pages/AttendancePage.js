import React, { useEffect, useState } from 'react';
import Sidebar from '../components/common/Sidebar';
import { attendanceAPI } from '../services/api';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';

const AttendancePage = () => {
  const { user } = useAuth();
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [checkingIn, setCheckingIn] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const { data } = await attendanceAPI.getMyHistory();
        setRecords(data.data.records);
      } catch { toast.error('Failed to load attendance'); }
      finally { setLoading(false); }
    };
    load();
  }, []);

  const handleCheckIn = async () => {
    const busId = user?.enrolledRoute?.assignedBus || null;
    if (!busId) return toast.error('No bus found for your route. Contact admin.');
    setCheckingIn(true);
    try {
      const { data } = await attendanceAPI.checkIn({ busId, stopName: user.busStop, method: 'manual' });
      setRecords(prev => [data.data.attendance, ...prev]);
      toast.success('Checked in successfully!');
    } catch (err) { toast.error(err.response?.data?.message || 'Check-in failed'); }
    finally { setCheckingIn(false); }
  };

  const presentDays = records.filter(r => r.present).length;
  const attendancePct = records.length ? Math.round((presentDays / records.length) * 100) : 0;

  return (
    <div className="app-layout">
      <Sidebar />
      <main className="main-content">
        <div className="page-header">
          <h1 className="page-title">Attendance</h1>
          <p className="page-subtitle">Your bus attendance history</p>
        </div>

        <div className="grid-3" style={{ marginBottom: 24 }}>
          <div className="stat-card">
            <div className="stat-icon" style={{ background: 'rgba(59,130,246,0.15)' }}><span>📅</span></div>
            <div><div className="stat-value">{records.length}</div><div className="stat-label">Total Days</div></div>
          </div>
          <div className="stat-card">
            <div className="stat-icon" style={{ background: 'rgba(34,197,94,0.15)' }}><span>✅</span></div>
            <div><div className="stat-value" style={{ color: 'var(--success)' }}>{presentDays}</div><div className="stat-label">Present Days</div></div>
          </div>
          <div className="stat-card">
            <div className="stat-icon" style={{ background: 'rgba(245,158,11,0.15)' }}><span>📊</span></div>
            <div><div className="stat-value" style={{ color: 'var(--warning)' }}>{attendancePct}%</div><div className="stat-label">Attendance Rate</div></div>
          </div>
        </div>

        <div className="card" style={{ marginBottom: 20 }}>
          <div style={{ fontWeight: 700, marginBottom: 12 }}>Today's Check-In</div>
          <button className="btn btn-success" onClick={handleCheckIn} disabled={checkingIn}>
            {checkingIn ? 'Checking in...' : '✅ Mark Attendance'}
          </button>
        </div>

        <div className="card">
          <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 16 }}>History</div>
          {loading ? <div className="spinner" style={{ margin: '20px auto' }} /> : (
            <div className="table-wrapper">
              <table>
                <thead><tr><th>Date</th><th>Bus</th><th>Check In</th><th>Check Out</th><th>Stop</th><th>Status</th></tr></thead>
                <tbody>
                  {records.map(r => (
                    <tr key={r._id}>
                      <td style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 13 }}>{new Date(r.date).toLocaleDateString()}</td>
                      <td>{r.bus?.busNumber || '—'}</td>
                      <td style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 13 }}>{r.checkInTime ? new Date(r.checkInTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                      <td style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 13 }}>{r.checkOutTime ? new Date(r.checkOutTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '—'}</td>
                      <td>{r.checkInStop || '—'}</td>
                      <td><span className={`badge ${r.present ? 'badge-success' : 'badge-danger'}`}>{r.present ? 'Present' : 'Absent'}</span></td>
                    </tr>
                  ))}
                  {records.length === 0 && <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 32 }}>No attendance records found</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default AttendancePage;
