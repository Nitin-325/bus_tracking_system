import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Sidebar from '../components/common/Sidebar';
import { attendanceAPI, busAPI } from '../services/api';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';

const AttendancePage = () => {
  const { user } = useAuth();
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(true);
  const [checkingIn, setCheckingIn] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [filter, setFilter] = useState('all'); // all | present | absent
  const [buses, setBuses] = useState([]);

  useEffect(() => {
    const load = async () => {
      try {
        const [{ data }, busData] = await Promise.all([
          attendanceAPI.getMyHistory(),
          busAPI.getAll({ route: user?.enrolledRouteId }).catch(() => ({ data: { data: { buses: [] } } })),
        ]);
        setRecords(data.data.records || []);
        setBuses(busData.data.data?.buses || []);
      } catch { toast.error('Failed to load attendance'); }
      finally { setLoading(false); }
    };
    load();
  }, [user?.enrolledRouteId]);

  const today = new Date().toISOString().slice(0, 10);
  const todayRecord = records.find(r => {
    const d = r.date ? r.date.slice(0, 10) : '';
    return d === today || new Date(r.date).toLocaleDateString() === new Date().toLocaleDateString();
  });
  const todayCheckedIn = !!todayRecord?.checkInTime;
  const todayCheckedOut = !!todayRecord?.checkOutTime;

  const getBusId = () => buses?.[0]?.id || user?.assignedBusId || null;

  const handleCheckIn = async () => {
    const busId = getBusId();
    if (!busId) return toast.error('No bus assigned yet. Contact admin.');
    setCheckingIn(true);
    try {
      const { data } = await attendanceAPI.checkIn({ busId, stopName: user.busStop, method: 'manual' });
      const rec = data.data.attendance;
      setRecords(prev => [rec, ...prev.filter(r => r.id !== rec.id)]);
      toast.success('✅ Checked in! Have a safe journey!');
    } catch (err) { toast.error(err.response?.data?.message || 'Check-in failed'); }
    finally { setCheckingIn(false); }
  };

  const handleCheckOut = async () => {
    const busId = getBusId();
    if (!busId) return toast.error('No bus assigned.');
    setCheckingOut(true);
    try {
      const { data } = await attendanceAPI.checkOut({ busId, stopName: user.busStop });
      const rec = data.data.attendance;
      setRecords(prev => prev.map(r => r.id === rec.id ? rec : r));
      toast.success('🏁 Checked out! See you tomorrow!');
    } catch (err) { toast.error(err.response?.data?.message || 'Check-out failed'); }
    finally { setCheckingOut(false); }
  };

  const presentDays = records.filter(r => r.present).length;
  const absentDays  = records.filter(r => !r.present).length;
  const pct = records.length ? Math.round((presentDays / records.length) * 100) : 0;

  const filtered = records.filter(r => {
    if (filter === 'present') return r.present;
    if (filter === 'absent')  return !r.present;
    return true;
  });

  // Monthly summary
  const byMonth = {};
  records.forEach(r => {
    const m = new Date(r.date).toLocaleDateString('en-IN', { month:'short', year:'numeric' });
    if (!byMonth[m]) byMonth[m] = { present:0, total:0 };
    byMonth[m].total++;
    if (r.present) byMonth[m].present++;
  });

  return (
    <div className="app-layout">
      <Sidebar />
      <main className="main-content">
        <div className="page-header" style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
          <div>
            <h1 className="page-title">Attendance</h1>
            <p className="page-subtitle">Your complete bus attendance record</p>
          </div>
          <Link to="/student" className="btn btn-ghost btn-sm">← Dashboard</Link>
        </div>

        {/* Stats */}
        <div className="grid-3" style={{ marginBottom:24 }}>
          {[
            { label:'Total Days', value: records.length, icon:'📅', color:'#3b82f6' },
            { label:'Present', value: presentDays, icon:'✅', color:'#22c55e' },
            { label:'Absent', value: absentDays, icon:'❌', color:'#ef4444' },
          ].map(s => (
            <div key={s.label} className="stat-card">
              <div className="stat-icon" style={{ background:`${s.color}22` }}><span>{s.icon}</span></div>
              <div>
                <div className="stat-value" style={{ color:s.color }}>{loading ? '...' : s.value}</div>
                <div className="stat-label">{s.label}</div>
              </div>
            </div>
          ))}
        </div>

        {/* Attendance percentage */}
        <div className="card" style={{ marginBottom:20 }}>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:10 }}>
            <div style={{ fontWeight:700 }}>Overall Attendance Rate</div>
            <div style={{ fontWeight:800, fontSize:22, color: pct>=75 ? 'var(--success)' : pct>=50 ? 'var(--warning)' : 'var(--danger)' }}>
              {pct}%
            </div>
          </div>
          <div style={{ height:8, background:'var(--bg-secondary)', borderRadius:4, overflow:'hidden' }}>
            <div style={{ height:'100%', width:`${pct}%`, borderRadius:4, transition:'width 0.6s',
              background: pct>=75 ? 'var(--success)' : pct>=50 ? 'var(--warning)' : 'var(--danger)' }} />
          </div>
          <div style={{ fontSize:12, color:'var(--text-muted)', marginTop:8 }}>
            {pct >= 75 ? '✅ Good standing — Keep it up!' : pct >= 50 ? '⚠️ Below recommended. Try to maintain 75%+' : '❌ Low attendance. Please contact admin.'}
          </div>
        </div>

        {/* Today's check-in/out */}
        <div className="card" style={{ marginBottom:20 }}>
          <div style={{ fontWeight:700, marginBottom:14 }}>
            Today — {new Date().toLocaleDateString('en-IN', { weekday:'long', day:'numeric', month:'long' })}
          </div>
          <div style={{ background:'var(--bg-secondary)', borderRadius:12, padding:14, marginBottom:14 }}>
            <div style={{ fontSize:13, color:'var(--text-muted)', marginBottom:8 }}>Your pickup stop</div>
            <div style={{ fontWeight:600, display:'flex', alignItems:'center', gap:6 }}>
              <span>📍</span> {user?.busStop || 'Not set'}
            </div>
          </div>
          {todayRecord && (
            <div style={{ display:'flex', gap:10, flexWrap:'wrap', marginBottom:14 }}>
              {todayRecord.checkInTime && (
                <div style={{ background:'rgba(34,197,94,0.1)', border:'1px solid rgba(34,197,94,0.3)', borderRadius:8, padding:'8px 14px', fontSize:13 }}>
                  ✅ Checked In: <strong>{new Date(todayRecord.checkInTime).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</strong>
                  {todayRecord.checkInStop && <span style={{ color:'var(--text-muted)', marginLeft:4 }}>at {todayRecord.checkInStop}</span>}
                </div>
              )}
              {todayRecord.checkOutTime && (
                <div style={{ background:'rgba(59,130,246,0.1)', border:'1px solid rgba(59,130,246,0.3)', borderRadius:8, padding:'8px 14px', fontSize:13 }}>
                  🏁 Checked Out: <strong>{new Date(todayRecord.checkOutTime).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</strong>
                </div>
              )}
            </div>
          )}
          <div style={{ display:'flex', gap:10 }}>
            <button className="btn btn-success" style={{ flex:1 }} onClick={handleCheckIn}
              disabled={checkingIn || todayCheckedIn}>
              {checkingIn ? '⏳ Processing...' : todayCheckedIn ? '✅ Already Checked In' : '✅ Check In (Boarding)'}
            </button>
            <button className="btn btn-ghost" style={{ flex:1 }} onClick={handleCheckOut}
              disabled={checkingOut || !todayCheckedIn || todayCheckedOut}>
              {checkingOut ? '⏳...' : todayCheckedOut ? '🏁 Already Checked Out' : '🏁 Check Out (Arrived)'}
            </button>
          </div>
        </div>

        {/* Monthly summary */}
        {Object.keys(byMonth).length > 0 && (
          <div className="card" style={{ marginBottom:20 }}>
            <div style={{ fontWeight:700, fontSize:15, marginBottom:14 }}>Monthly Summary</div>
            <div style={{ display:'flex', gap:10, flexWrap:'wrap' }}>
              {Object.entries(byMonth).map(([month, data]) => {
                const mpct = Math.round((data.present / data.total) * 100);
                return (
                  <div key={month} style={{ background:'var(--bg-secondary)', borderRadius:10, padding:'10px 14px', minWidth:100, textAlign:'center' }}>
                    <div style={{ fontSize:11, color:'var(--text-muted)', marginBottom:4 }}>{month}</div>
                    <div style={{ fontWeight:700, fontSize:16, color: mpct>=75?'var(--success)':mpct>=50?'var(--warning)':'var(--danger)' }}>{mpct}%</div>
                    <div style={{ fontSize:11, color:'var(--text-muted)' }}>{data.present}/{data.total} days</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* History table */}
        <div className="card">
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:16 }}>
            <div style={{ fontWeight:700, fontSize:16 }}>History ({filtered.length} records)</div>
            <div style={{ display:'flex', gap:6 }}>
              {['all','present','absent'].map(f => (
                <button key={f} onClick={() => setFilter(f)}
                  className={`btn btn-sm ${filter===f ? 'btn-primary' : 'btn-ghost'}`}>
                  {f==='all'?'All':f==='present'?'✅ Present':'❌ Absent'}
                </button>
              ))}
            </div>
          </div>
          {loading ? <div className="spinner" style={{ margin:'20px auto' }} /> : (
            <div className="table-wrapper">
              <table>
                <thead>
                  <tr><th>Date</th><th>Bus</th><th>Check In</th><th>Check Out</th><th>Stop</th><th>Method</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {filtered.map(r => (
                    <tr key={r.id || r._id}>
                      <td style={{ fontFamily:'JetBrains Mono,monospace', fontSize:13 }}>
                        {new Date(r.date).toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric' })}
                      </td>
                      <td>{r.bus?.busNumber || '—'}</td>
                      <td style={{ fontFamily:'JetBrains Mono,monospace', fontSize:13 }}>
                        {r.checkInTime ? new Date(r.checkInTime).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}) : '—'}
                      </td>
                      <td style={{ fontFamily:'JetBrains Mono,monospace', fontSize:13 }}>
                        {r.checkOutTime ? new Date(r.checkOutTime).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}) : '—'}
                      </td>
                      <td>{r.checkInStop || '—'}</td>
                      <td>
                        <span className="badge badge-default" style={{ textTransform:'capitalize' }}>
                          {r.method || 'manual'}
                        </span>
                      </td>
                      <td>
                        <span className={`badge ${r.present ? 'badge-success' : 'badge-danger'}`}>
                          {r.present ? '✅ Present' : '❌ Absent'}
                        </span>
                      </td>
                    </tr>
                  ))}
                  {filtered.length === 0 && (
                    <tr><td colSpan={7} style={{ textAlign:'center', color:'var(--text-muted)', padding:32 }}>
                      No records found
                    </td></tr>
                  )}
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
