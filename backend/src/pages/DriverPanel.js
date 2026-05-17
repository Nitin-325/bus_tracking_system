import React, { useEffect, useState, useRef, useCallback } from 'react';
import Sidebar from '../components/common/Sidebar';
import LiveMap from '../components/map/LiveMap';
import { driverAPI, locationAPI, messageAPI } from '../services/api';
import { useGeolocation } from '../hooks/useBusTracking';
import { useSocket } from '../context/SocketContext';
import toast from 'react-hot-toast';

const GPS_INTERVAL_MS = 5_000;

const formatDuration = (s) => [
  Math.floor(s / 3600),
  Math.floor((s % 3600) / 60),
  s % 60,
].map((n) => String(n).padStart(2, '0')).join(':');

const StatBox = ({ value, label, color }) => (
  <div style={{ background: 'var(--bg-hover)', borderRadius: 8, padding: '12px 14px' }}>
    <div style={{ fontSize: 22, fontWeight: 700, fontFamily: 'JetBrains Mono, monospace', color }}>{value}</div>
    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{label}</div>
  </div>
);

// ── Compose Message Modal ─────────────────────────────────────────────────────
const ComposeModal = ({ admins, onClose, onMessageSent }) => {
  const [form, setForm] = useState({ receiverId: '', subject: '', body: '', type: 'general', priority: 'normal' });
  const [sending, setSending] = useState(false);

  const handleSend = async () => {
    if (!form.receiverId || !form.subject.trim() || !form.body.trim()) {
      return toast.error('Please fill all fields');
    }
    setSending(true);
    try {
      const { data } = await messageAPI.send(form);
      toast.success('Message sent to admin!');
      onMessageSent(data.data.message);
      onClose();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to send message');
    } finally {
      setSending(false);
    }
  };

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div className="card" style={{ width: 460, maxWidth: '95vw' }}>
        <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 16 }}>✉️ New Message to Admin</div>
        <div className="form-group" style={{ marginBottom: 12 }}>
          <label className="form-label">To (Admin) *</label>
          <select className="form-input" value={form.receiverId} onChange={e => setForm(f => ({ ...f, receiverId: e.target.value }))}>
            <option value="">— Select Admin —</option>
            {admins.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
        <div className="form-group" style={{ marginBottom: 12 }}>
          <label className="form-label">Type</label>
          <select className="form-input" value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
            <option value="general">General</option>
            <option value="alert">Alert</option>
            <option value="delay">Delay Notice</option>
            <option value="emergency">Emergency</option>
          </select>
        </div>
        <div className="form-group" style={{ marginBottom: 12 }}>
          <label className="form-label">Subject *</label>
          <input className="form-input" value={form.subject} onChange={e => setForm(f => ({ ...f, subject: e.target.value }))} placeholder="Brief subject..." />
        </div>
        <div className="form-group" style={{ marginBottom: 16 }}>
          <label className="form-label">Message *</label>
          <textarea className="form-input" rows={4} value={form.body} onChange={e => setForm(f => ({ ...f, body: e.target.value }))} placeholder="Type your message..." />
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button className="btn btn-ghost" style={{ flex: 1 }} onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" style={{ flex: 1 }} onClick={handleSend} disabled={sending}>
            {sending ? 'Sending...' : '📤 Send Message'}
          </button>
        </div>
      </div>
    </div>
  );
};

// ── Message Row ───────────────────────────────────────────────────────────────
const typeColors = { general: '#3b82f6', alert: '#f59e0b', delay: '#8b5cf6', emergency: '#ef4444' };

const MessageRow = ({ msg, mode, onRead, onDelete }) => {
  const [expanded, setExpanded] = useState(false);
  const isUnread = mode === 'inbox' && !msg.isRead;
  const contact = mode === 'inbox' ? msg.sender : msg.receiver;

  const handleClick = () => {
    setExpanded(!expanded);
    if (isUnread && !expanded) onRead(msg.id);
  };

  return (
    <div onClick={handleClick} style={{
      borderRadius: 8, padding: '12px 14px', cursor: 'pointer', marginBottom: 8,
      background: isUnread ? 'rgba(59,130,246,0.08)' : 'var(--bg-hover)',
      border: `1px solid ${isUnread ? 'rgba(59,130,246,0.3)' : 'var(--border)'}`,
      transition: 'all 0.15s',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            {isUnread && <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)', display: 'inline-block', flexShrink: 0 }} />}
            <span style={{ fontWeight: isUnread ? 700 : 500, fontSize: 14, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {msg.subject}
            </span>
            <span style={{ fontSize: 11, padding: '2px 6px', borderRadius: 4, background: (typeColors[msg.type] || '#3b82f6') + '22', color: typeColors[msg.type] || '#3b82f6', flexShrink: 0 }}>
              {msg.type}
            </span>
          </div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {mode === 'inbox' ? 'From' : 'To'}: <b style={{ color: 'var(--text-secondary)' }}>{contact?.name || 'Unknown'}</b>
            &nbsp;·&nbsp;{new Date(msg.createdAt).toLocaleString()}
          </div>
        </div>
        <button onClick={e => { e.stopPropagation(); onDelete(msg.id); }}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', fontSize: 16, padding: '0 4px', flexShrink: 0 }}
          title="Delete">🗑</button>
      </div>
      {expanded && (
        <div style={{ marginTop: 10, padding: '10px 12px', background: 'var(--bg-card)', borderRadius: 6, fontSize: 14, lineHeight: 1.6, color: 'var(--text-primary)', whiteSpace: 'pre-wrap', borderLeft: '3px solid var(--accent)' }}>
          {msg.body}
        </div>
      )}
    </div>
  );
};

// ── Communication Panel ───────────────────────────────────────────────────────
const CommunicationPanel = ({ socket }) => {
  const [activeTab, setActiveTab] = useState('inbox');
  const [inbox, setInbox] = useState([]);
  const [sent, setSent] = useState([]);
  const [admins, setAdmins] = useState([]);
  const [loadingInbox, setLoadingInbox] = useState(true);
  const [loadingSent, setLoadingSent] = useState(true);
  const [showCompose, setShowCompose] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const fetchInbox = useCallback(async () => {
    try {
      const { data } = await messageAPI.getInbox();
      setInbox(data.data.messages);
      setUnreadCount(data.data.unreadCount);
    } catch {
      toast.error('Failed to load inbox');
    } finally {
      setLoadingInbox(false);
    }
  }, []);

  const fetchSent = useCallback(async () => {
    try {
      const { data } = await messageAPI.getSent();
      setSent(data.data.messages);
    } catch {
      toast.error('Failed to load sent messages');
    } finally {
      setLoadingSent(false);
    }
  }, []);

  useEffect(() => {
    fetchInbox();
    fetchSent();
    messageAPI.getAdmins().then(({ data }) => setAdmins(data.data.admins)).catch(() => {});
  }, [fetchInbox, fetchSent]);

  useEffect(() => {
    if (!socket) return;
    const handler = ({ message }) => {
      setInbox(prev => [message, ...prev]);
      setUnreadCount(c => c + 1);
      toast(`📨 New message from ${message.sender?.name || 'Admin'}: ${message.subject}`, { duration: 6000 });
    };
    socket.on('new_message', handler);
    return () => socket.off('new_message', handler);
  }, [socket]);

  const handleRead = async (id) => {
    try {
      await messageAPI.markRead(id);
      setInbox(prev => prev.map(m => m.id === id ? { ...m, isRead: true } : m));
      setUnreadCount(c => Math.max(0, c - 1));
    } catch {}
  };

  const handleDelete = async (id) => {
    try {
      await messageAPI.deleteMsg(id);
      setInbox(prev => prev.filter(m => m.id !== id));
      setSent(prev => prev.filter(m => m.id !== id));
      toast.success('Deleted');
    } catch { toast.error('Failed to delete'); }
  };

  const handleMarkAllRead = async () => {
    try {
      await messageAPI.markAllRead();
      setInbox(prev => prev.map(m => ({ ...m, isRead: true })));
      setUnreadCount(0);
      toast.success('All marked as read');
    } catch {}
  };

  const tabs = [
    { key: 'inbox', label: 'Inbox', icon: '📥', badge: unreadCount },
    { key: 'sent',  label: 'Sent',  icon: '📤', badge: 0 },
  ];
  const currentList = activeTab === 'inbox' ? inbox : sent;
  const loading     = activeTab === 'inbox' ? loadingInbox : loadingSent;

  return (
    <div className="card" style={{ marginTop: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 16 }}>💬 Communication</div>
        <button className="btn btn-primary btn-sm" onClick={() => setShowCompose(true)}>✉️ Send Message</button>
      </div>

      <div style={{ display: 'flex', gap: 4, marginBottom: 16, borderBottom: '1px solid var(--border)' }}>
        {tabs.map(t => (
          <button key={t.key} onClick={() => setActiveTab(t.key)} style={{
            padding: '8px 16px', background: 'none', border: 'none', cursor: 'pointer',
            fontFamily: 'inherit', fontSize: 14, fontWeight: 600,
            color: activeTab === t.key ? 'var(--accent)' : 'var(--text-secondary)',
            borderBottom: activeTab === t.key ? '2px solid var(--accent)' : '2px solid transparent',
            marginBottom: -1, display: 'flex', alignItems: 'center', gap: 6,
          }}>
            {t.icon} {t.label}
            {t.badge > 0 && (
              <span style={{ background: 'var(--danger)', color: '#fff', borderRadius: 10, fontSize: 11, padding: '1px 6px', fontWeight: 700 }}>
                {t.badge}
              </span>
            )}
          </button>
        ))}
        {activeTab === 'inbox' && unreadCount > 0 && (
          <button className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto', fontSize: 12 }} onClick={handleMarkAllRead}>
            ✓ Mark all read
          </button>
        )}
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: 40 }}><div className="spinner" /></div>
      ) : currentList.length === 0 ? (
        <div style={{ textAlign: 'center', padding: 40 }}>
          <div style={{ fontSize: 36, marginBottom: 10 }}>{activeTab === 'inbox' ? '📭' : '📤'}</div>
          <div style={{ color: 'var(--text-muted)', fontSize: 14 }}>
            {activeTab === 'inbox' ? 'No messages in inbox' : 'No sent messages yet'}
          </div>
        </div>
      ) : (
        <div>
          {currentList.map(msg => (
            <MessageRow key={msg.id} msg={msg} mode={activeTab} onRead={handleRead} onDelete={handleDelete} />
          ))}
        </div>
      )}

      {showCompose && (
        <ComposeModal
          admins={admins}
          onClose={() => setShowCompose(false)}
          onMessageSent={(newMessage) => {
            setSent(prev => [newMessage, ...prev]);
            setActiveTab('sent');
          }}
        />
      )}
    </div>
  );
};

// ── Main DriverPanel ──────────────────────────────────────────────────────────
const DriverPanel = () => {
  const [bus, setBus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [isTransmitting, setIsTransmitting] = useState(false);
  const [lastSent, setLastSent] = useState(null);
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [emergencyMsg, setEmergencyMsg] = useState('');
  const [sendingEmergency, setSendingEmergency] = useState(false);
  const [tripStats, setTripStats] = useState({ duration: 0, updates: 0 });
  const intervalRef = useRef(null);
  const durationRef = useRef(null);
  const tripStartRef = useRef(null);

  const { position, error: gpsError } = useGeolocation();
  const { socket } = useSocket();
  const positionRef = useRef(position);
  useEffect(() => { positionRef.current = position; }, [position]);

  useEffect(() => {
    driverAPI.getMyBus()
      .then(({ data }) => setBus(data.data.bus))
      .catch((err) => toast.error(err.response?.data?.message || 'Failed to load bus'))
      .finally(() => setLoading(false));
  }, []);

  const sendGPS = useCallback(async () => {
    const pos = positionRef.current;
    if (!bus?.id || !pos) return;
    try {
      await locationAPI.updateLocation({ busId: bus.id, lat: pos.lat, lng: pos.lng, speed: pos.speed, heading: pos.heading, accuracy: pos.accuracy });
      setLastSent(new Date());
      setTripStats((prev) => ({ ...prev, updates: prev.updates + 1 }));
    } catch {}
  }, [bus?.id]);

  useEffect(() => {
    if (!isTransmitting) { clearInterval(intervalRef.current); return; }
    intervalRef.current = setInterval(sendGPS, GPS_INTERVAL_MS);
    return () => clearInterval(intervalRef.current);
  }, [isTransmitting, sendGPS]);

  useEffect(() => {
    if (!isTransmitting) { clearInterval(durationRef.current); return; }
    durationRef.current = setInterval(() => {
      if (tripStartRef.current) setTripStats((prev) => ({ ...prev, duration: Math.floor((Date.now() - tripStartRef.current) / 1000) }));
    }, 1000);
    return () => clearInterval(durationRef.current);
  }, [isTransmitting]);

  const handleStartTrip = async () => {
    try {
      const { data } = await driverAPI.startTrip();
      setBus(data.data.bus); setIsTransmitting(true); tripStartRef.current = Date.now();
      setTripStats({ duration: 0, updates: 0 });
      toast.success('Trip started! GPS is now transmitting.', { icon: '🟢' });
    } catch (err) { toast.error(err.response?.data?.message || 'Failed to start trip'); }
  };

  const handleEndTrip = async () => {
    try {
      const { data } = await driverAPI.endTrip();
      setBus(data.data.bus); setIsTransmitting(false);
      toast.success('Trip ended.', { icon: '🏁' });
    } catch (err) { toast.error(err.response?.data?.message || 'Failed to end trip'); }
  };

  const handleEmergency = async () => {
    if (!emergencyMsg.trim()) return toast.error('Please describe the emergency');
    setSendingEmergency(true);
    try {
      await driverAPI.emergency({ message: emergencyMsg, lat: positionRef.current?.lat, lng: positionRef.current?.lng });
      toast.error('🚨 Emergency alert sent to admin!', { duration: 8000 });
      setEmergencyOpen(false); setEmergencyMsg('');
    } catch { toast.error('Failed to send emergency alert'); }
    finally { setSendingEmergency(false); }
  };

  const liveMapBus = position
    ? [{ ...bus, lastLocation: { lat: position.lat, lng: position.lng, speed: position.speed, heading: position.heading } }]
    : bus?.lastLocation ? [bus] : [];

  if (loading) return (
    <div className="app-layout"><Sidebar />
      <main className="main-content" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}><div className="spinner" /></main>
    </div>
  );

  return (
    <div className="app-layout">
      <Sidebar />
      <main className="main-content">
        <div className="page-header">
          <h1 className="page-title">Driver Panel</h1>
          <p className="page-subtitle">{bus ? `Bus ${bus.busNumber} — ${bus.assignedRoute?.routeName || 'No Route'}` : 'No bus assigned'}</p>
        </div>

        {!bus ? (
          <div className="card" style={{ textAlign: 'center', padding: 40 }}>
            <div style={{ fontSize: 48, marginBottom: 12 }}>🚌</div>
            <div style={{ fontWeight: 600, fontSize: 18 }}>No Bus Assigned</div>
            <div style={{ color: 'var(--text-secondary)', marginTop: 6 }}>Please contact admin to assign a bus to your account.</div>
          </div>
        ) : (
          <>
            {gpsError && (
              <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid var(--danger)', borderRadius: 8, padding: '10px 16px', marginBottom: 16, fontSize: 13, color: 'var(--danger)' }}>
                ⚠️ GPS Error: {gpsError}
              </div>
            )}

            <div className="grid-2" style={{ marginBottom: 20 }}>
              <div className="card">
                <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 16 }}>Trip Control</div>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  {!bus.isOnTrip ? (
                    <button className="btn btn-success btn-lg" onClick={handleStartTrip} disabled={!position || !!gpsError} title={!position ? 'Waiting for GPS signal...' : ''}>▶ Start Trip</button>
                  ) : (
                    <button className="btn btn-danger btn-lg" onClick={handleEndTrip}>⏹ End Trip</button>
                  )}
                  <button className="btn btn-lg" style={{ background: '#7c1d1d', color: '#fca5a5', border: '1px solid #ef4444' }} onClick={() => setEmergencyOpen(true)}>🚨 Emergency</button>
                </div>
                {isTransmitting && (
                  <div style={{ marginTop: 14, display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--success)' }}>
                    <span className="status-dot online" />
                    Transmitting GPS • Last sent: {lastSent ? lastSent.toLocaleTimeString() : '—'}
                  </div>
                )}
              </div>
              <div className="card">
                <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 16 }}>Live Stats</div>
                <div className="grid-2" style={{ gap: 12 }}>
                  <StatBox value={`${position?.speed ?? 0}`} label="km/h" color="var(--accent)" />
                  <StatBox value={isTransmitting ? formatDuration(tripStats.duration) : '00:00:00'} label="Trip Duration" color="var(--success)" />
                  <StatBox value={tripStats.updates} label="GPS Updates Sent" color="var(--warning)" />
                  <StatBox value={position ? '✓' : '✗'} label="GPS Signal" color={position ? 'var(--success)' : 'var(--danger)'} />
                </div>
              </div>
            </div>

            <LiveMap buses={liveMapBus} stops={bus.assignedRoute?.stops || []} trackingBusId={bus.id} height="420px" />

            {bus.assignedRoute?.stops?.length > 0 && (
              <div className="card" style={{ marginTop: 20 }}>
                <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 14 }}>Route: {bus.assignedRoute.routeName}</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {[...bus.assignedRoute.stops].sort((a, b) => a.order - b.order).map((stop, i) => (
                    <div key={i} style={{ background: 'var(--bg-hover)', borderRadius: 8, padding: '8px 14px', fontSize: 13 }}>
                      <span style={{ color: 'var(--text-muted)', marginRight: 6 }}>{stop.order}.</span>
                      <span style={{ fontWeight: 500 }}>{stop.name}</span>
                      {stop.scheduledArrival && (
                        <span style={{ color: 'var(--accent)', marginLeft: 8, fontFamily: 'JetBrains Mono, monospace', fontSize: 12 }}>{stop.scheduledArrival}</span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ── Communication Panel (Inbox + Sent) ── */}
            <CommunicationPanel socket={socket} />
          </>
        )}

        {emergencyOpen && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.8)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <div className="card" style={{ width: 420, maxWidth: '95vw', borderColor: 'var(--danger)' }}>
              <div style={{ fontWeight: 700, fontSize: 20, color: 'var(--danger)', marginBottom: 16 }}>🚨 Emergency Alert</div>
              <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 16 }}>This will immediately notify all admins with your current location.</p>
              <div className="form-group">
                <label className="form-label">Describe the emergency *</label>
                <textarea className="form-input" rows={3} value={emergencyMsg} onChange={(e) => setEmergencyMsg(e.target.value)} placeholder="e.g. Accident, breakdown, medical emergency..." />
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="btn btn-ghost" style={{ flex: 1 }} onClick={() => { setEmergencyOpen(false); setEmergencyMsg(''); }}>Cancel</button>
                <button className="btn btn-danger" style={{ flex: 1 }} onClick={handleEmergency} disabled={sendingEmergency}>
                  {sendingEmergency ? 'Sending...' : '🚨 Send Alert'}
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

export default DriverPanel;
