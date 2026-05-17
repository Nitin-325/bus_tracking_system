/**
 * CommunicationCenter.jsx
 *
 * Gmail-style direct messaging + Quick broadcast (admin only):
 *  - Admin: quick broadcast to all students / route / bus + direct message to driver
 *  - Driver: handled by DriverCommunications
 *  - Student: read-only via StudentAlerts (in StudentDashboard)
 *
 * Uses messageAPI (direct messages) + notificationAPI (broadcasts).
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { messageAPI, notificationAPI } from '../../services/api';
import toast from 'react-hot-toast';
import { useSocket } from '../../context/SocketContext';

// ── Helpers ───────────────────────────────────────────────────────────────────
const fmtTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const diffMins = Math.floor((now - d) / 60000);
  if (diffMins < 1)    return 'Just now';
  if (diffMins < 60)   return `${diffMins}m ago`;
  if (diffMins < 1440) return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
};

const PRIORITY_META = {
  low:      { label: 'Low',      color: '#22c55e', bg: 'rgba(34,197,94,0.12)',  icon: '💬' },
  normal:   { label: 'Normal',   color: '#3b82f6', bg: 'rgba(59,130,246,0.12)', icon: '📣' },
  high:     { label: 'High',     color: '#f59e0b', bg: 'rgba(245,158,11,0.12)', icon: '⚠️' },
  critical: { label: 'Critical', color: '#ef4444', bg: 'rgba(239,68,68,0.15)',  icon: '🚨' },
};

// ── Shared micro-styles ───────────────────────────────────────────────────────
const labelStyle = {
  display: 'block', fontSize: 11, fontWeight: 700,
  color: 'var(--text-muted, #64748b)', textTransform: 'uppercase',
  letterSpacing: 0.6, marginBottom: 5,
};
const inputStyle = {
  width: '100%', boxSizing: 'border-box',
  background: 'rgba(255,255,255,0.05)',
  border: '1px solid rgba(255,255,255,0.1)',
  borderRadius: 8, color: 'var(--text-primary, #f1f5f9)',
  padding: '10px 12px', fontSize: 13, outline: 'none',
};
const ghostBtnStyle = {
  background: 'rgba(255,255,255,0.07)', border: 'none', borderRadius: 7,
  color: 'var(--text-secondary, #94a3b8)', padding: '5px 10px',
  cursor: 'pointer', fontSize: 11, fontWeight: 600,
};
const spinStyle = {
  display: 'inline-block', width: 12, height: 12,
  border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff',
  borderRadius: '50%', animation: 'spin 0.8s linear infinite',
};

const EmptyState = ({ icon, text, sub }) => (
  <div style={{ textAlign: 'center', padding: '32px 0', color: 'var(--text-muted, #64748b)' }}>
    <div style={{ fontSize: 36, marginBottom: 10 }}>{icon}</div>
    <div style={{ fontSize: 13 }}>{text}</div>
    {sub && <div style={{ fontSize: 12, marginTop: 4, color: 'rgba(255,255,255,0.18)' }}>{sub}</div>}
  </div>
);

// ── Message Card ──────────────────────────────────────────────────────────────
const MessageCard = ({ msg, isSent, onDelete }) => {
  const m = PRIORITY_META[msg.priority] || PRIORITY_META.normal;
  return (
    <div style={{
      background: 'var(--bg-card, #1a1f2e)',
      border: `1px solid ${m.color}33`,
      borderLeft: `3px solid ${m.color}`,
      borderRadius: 10,
      padding: '12px 14px',
      marginBottom: 10,
      animation: 'slideIn 0.25s ease',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          {/* Header row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 700, fontSize: 13, color: 'var(--text-primary, #f1f5f9)' }}>
              {msg.subject}
            </span>
            <span style={{
              background: m.bg, color: m.color, borderRadius: 20,
              padding: '1px 8px', fontSize: 10, fontWeight: 700,
            }}>
              {m.icon} {(msg.priority || 'normal').toUpperCase()}
            </span>
            {!isSent && !msg.isRead && (
              <span style={{ background: '#3b82f6', color: '#fff', borderRadius: 20, padding: '1px 7px', fontSize: 10, fontWeight: 700 }}>
                NEW
              </span>
            )}
          </div>
          {/* Body */}
          <div style={{ fontSize: 13, color: 'var(--text-secondary, #94a3b8)', lineHeight: 1.55, marginBottom: 6 }}>
            {msg.body}
          </div>
          {/* Meta row */}
          <div style={{ fontSize: 11, color: 'var(--text-muted, #64748b)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {isSent
              ? <span>📤 To: <b style={{ color: 'var(--text-secondary, #94a3b8)' }}>
                  {msg.receiver?.name || 'Driver'}
                </b> ({msg.receiver?.role || 'driver'})</span>
              : <span>📥 From: <b style={{ color: 'var(--text-secondary, #94a3b8)' }}>
                  {msg.sender?.name || 'Unknown'}
                </b> ({msg.sender?.role || ''})</span>
            }
            <span>🕐 {fmtTime(msg.createdAt)}</span>
          </div>
        </div>
        {onDelete && (
          <button
            onClick={() => onDelete(msg.id)}
            title="Delete"
            style={{ background: 'none', border: 'none', color: 'var(--text-muted, #64748b)', cursor: 'pointer', fontSize: 18, padding: '0 2px', flexShrink: 0, lineHeight: 1 }}
          >×</button>
        )}
      </div>
    </div>
  );
};

// ══════════════════════════════════════════════════════════════════════════════
// Main CommunicationCenter Component
// ══════════════════════════════════════════════════════════════════════════════
const CommunicationCenter = ({
  role = 'admin',
  routes = [],
  buses = [],
  users = [],
  driverBusId = null,
  inline = false,
}) => {
  const { socket = null } = useSocket();

  // Compose form
  const [form, setForm]       = useState({ receiverId: '', subject: '', body: '', priority: 'normal' });
  const [sending, setSending] = useState(false);

  // Quick broadcast (admin only)
  const [broadcasting, setBroadcasting] = useState(false);

  const QUICK_TEMPLATES = [
    { key: 'delay',     icon: '⏰', label: 'Running Late',     color: '#f59e0b',
      title: 'Bus Running Late', body: 'Your bus is running behind schedule. ETA updated shortly.', priority: 'high' },
    { key: 'arriving',  icon: '📍', label: 'Approaching Stop', color: '#22c55e',
      title: '🚌 Bus Approaching', body: 'Your bus is approaching. Please be ready at your stop.', priority: 'normal' },
    { key: 'emergency', icon: '🚨', label: 'Emergency',        color: '#ef4444',
      title: '🚨 Emergency Alert', body: 'An emergency has been reported. Please contact school.', priority: 'critical' },
    { key: 'dismissed', icon: '🏫', label: 'School Dismissed', color: '#8b5cf6',
      title: '🏫 School Dismissed', body: 'School is dismissed. Buses are departing now.', priority: 'normal' },
  ];

  const sendQuickBroadcast = useCallback(async (tpl) => {
    setBroadcasting(true);
    try {
      await notificationAPI.send({
        title:      tpl.title,
        body:       tpl.body,
        priority:   tpl.priority,
        type:       'general',
        targetType: 'all',
      });
      // Backend handles socket relay via io.emit('notification') — no client emit needed
      toast.success(`✅ "${tpl.title}" broadcast sent to all students!`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Broadcast failed');
    } finally {
      setBroadcasting(false);
    }
  }, []);

  // Contacts list (drivers for admin, admins for driver — but driver uses DriverCommunications)
  const [contacts, setContacts] = useState([]);

  // Message boxes
  const [sentMsgs,     setSentMsgs]     = useState([]);
  const [incomingMsgs, setIncomingMsgs] = useState([]);
  const [loadingSent,  setLoadingSent]  = useState(false);
  const [loadingIn,    setLoadingIn]    = useState(false);
  const [unreadCount,  setUnreadCount]  = useState(0);

  const [activeTab, setActiveTab] = useState('compose');

  // Dedup real-time messages
  const seenIds = useRef(new Set());

  // ── Load contacts ─────────────────────────────────────────────────────────
  useEffect(() => {
    if (role === 'admin') {
      messageAPI.getDrivers()
        .then(r => setContacts(r.data?.data?.drivers || []))
        .catch(() => {});
    }
  }, [role]);

  // ── Load Sent box ─────────────────────────────────────────────────────────
  const loadSent = useCallback(async () => {
    setLoadingSent(true);
    try {
      const r = await messageAPI.getSent();
      setSentMsgs(r.data?.data?.messages || []);
    } catch { /* silent */ }
    finally { setLoadingSent(false); }
  }, []);

  // ── Load Incoming box ─────────────────────────────────────────────────────
  // Backend getIncoming:
  //   admin  → returns only messages WHERE senderRole = 'driver' AND receiverId = admin.id
  //   driver → returns all messages WHERE receiverId = driver.id (from admin, etc.)
  const loadIncoming = useCallback(async () => {
    setLoadingIn(true);
    try {
      const r = await messageAPI.getIncoming();
      const msgs = r.data?.data?.messages || [];
      setIncomingMsgs(prev => {
        const prevIds = new Set(prev.map(m => m.id));
        const fresh   = msgs.filter(m => !prevIds.has(m.id));
        fresh.forEach(m => seenIds.current.add(m.id));
        // Merge: fresh new ones on top, keep existing ones below
        return [...fresh, ...prev];
      });
      setUnreadCount(msgs.filter(m => !m.isRead).length);
    } catch { /* silent */ }
    finally { setLoadingIn(false); }
  }, []);

  // Initial load
  useEffect(() => {
    loadSent();
    loadIncoming();
  }, [loadSent, loadIncoming]);

  // Poll incoming every 30s
  useEffect(() => {
    const id = setInterval(loadIncoming, 30000);
    return () => clearInterval(id);
  }, [loadIncoming]);

  // ── Real-time: new_message socket event ───────────────────────────────────
  // When someone sends us a message, the backend emits new_message to our user room.
  // We add it directly to incomingMsgs without waiting for next poll.
  useEffect(() => {
    if (!socket) return;
    const onNewMessage = (data) => {
      const msg = data?.message;
      if (!msg) return;
      if (seenIds.current.has(msg.id)) return; // prevent duplicate
      seenIds.current.add(msg.id);
      setIncomingMsgs(prev => [msg, ...prev]);
      setUnreadCount(c => c + 1);
      toast(`📩 ${msg.sender?.name || 'New message'}: ${msg.subject}`, {
        icon: '💬', duration: 6000,
        style: { background: '#1e293b', color: '#fff', border: '1px solid #3b82f6' },
      });
    };
    socket.on('new_message', onNewMessage);
    return () => socket.off('new_message', onNewMessage);
  }, [socket]);

  // ── Send message ──────────────────────────────────────────────────────────
  // POST /messages/send  → backend saves to DB, emits new_message to receiver's socket room
  // Result: message appears in OUR sent box + receiver's incoming box (real-time)
  const handleSend = async () => {
    if (!form.receiverId)     return toast.error('Select a recipient');
    if (!form.subject.trim()) return toast.error('Subject is required');
    if (!form.body.trim())    return toast.error('Message body is required');

    setSending(true);
    try {
      const res = await messageAPI.send({
        receiverId: form.receiverId,
        subject:    form.subject.trim(),
        body:       form.body.trim(),
        priority:   form.priority,
        type:       'general',
      });
      const newMsg = res.data?.data?.message;
      // Immediately add to our own Sent box (no refresh needed)
      if (newMsg) setSentMsgs(prev => [newMsg, ...prev]);
      toast.success('✅ Message sent!');
      setForm({ receiverId: '', subject: '', body: '', priority: 'normal' });
      setActiveTab('sent'); // show user their sent message right away
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to send message');
    } finally {
      setSending(false);
    }
  };

  // ── Tab change: mark all read when opening Incoming ───────────────────────
  const handleTabChange = (tab) => {
    setActiveTab(tab);
    if (tab === 'incoming' && unreadCount > 0) {
      messageAPI.markAllRead().catch(() => {});
      setIncomingMsgs(prev => prev.map(m => ({ ...m, isRead: true })));
      setUnreadCount(0);
    }
  };

  // ── Delete ────────────────────────────────────────────────────────────────
  const deleteSent = async (id) => {
    try { await messageAPI.delete(id); setSentMsgs(p => p.filter(m => m.id !== id)); }
    catch { toast.error('Failed to delete'); }
  };
  const deleteIncoming = async (id) => {
    try { await messageAPI.delete(id); setIncomingMsgs(p => p.filter(m => m.id !== id)); }
    catch { toast.error('Failed to delete'); }
  };

  // ── Tab style ─────────────────────────────────────────────────────────────
  const tabStyle = (tab) => ({
    padding: '8px 16px', background: 'none', border: 'none', cursor: 'pointer',
    fontFamily: 'inherit', fontSize: 13, fontWeight: 600,
    color: activeTab === tab ? 'var(--accent, #3b82f6)' : 'var(--text-secondary, #94a3b8)',
    borderBottom: activeTab === tab ? '2px solid var(--accent, #3b82f6)' : '2px solid transparent',
    marginBottom: -1, transition: 'color 0.15s', position: 'relative',
  });

  // ── COMPOSE TAB ───────────────────────────────────────────────────────────
  const renderCompose = () => (
    <div style={{ padding: '16px 0 4px' }}>

      {/* ── QUICK BROADCAST (admin only) ───────────────────────────────── */}
      {role === 'admin' && (
        <div style={{
          background: 'rgba(59,130,246,0.06)',
          border: '1px solid rgba(59,130,246,0.2)',
          borderRadius: 12,
          padding: '14px 16px',
          marginBottom: 20,
        }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted, #64748b)', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 10 }}>
            ⚡ Quick Broadcast → All Students
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {QUICK_TEMPLATES.map(tpl => (
              <button
                key={tpl.key}
                onClick={() => sendQuickBroadcast(tpl)}
                disabled={broadcasting}
                style={{
                  background: `${tpl.color}18`,
                  border: `1px solid ${tpl.color}50`,
                  borderRadius: 9, color: tpl.color,
                  padding: '8px 14px', fontSize: 12, fontWeight: 600,
                  cursor: broadcasting ? 'not-allowed' : 'pointer',
                  display: 'flex', alignItems: 'center', gap: 5,
                  opacity: broadcasting ? 0.5 : 1, transition: 'all 0.15s',
                }}
              >
                {tpl.icon} {tpl.label}
              </button>
            ))}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted, #64748b)', marginTop: 8 }}>
            These broadcast instantly to all students via notification + socket.
          </div>
        </div>
      )}

      {/* Divider between broadcast and direct message (admin only) */}
      {role === 'admin' && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
          <div style={{ flex: 1, height: 1, background: 'var(--border, rgba(255,255,255,0.08))' }} />
          <span style={{ fontSize: 11, color: 'var(--text-muted, #64748b)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8 }}>Direct Message to Driver</span>
          <div style={{ flex: 1, height: 1, background: 'var(--border, rgba(255,255,255,0.08))' }} />
        </div>
      )}

      {/* Recipient */}
      <div style={{ marginBottom: 12 }}>
        <label style={labelStyle}>To (Driver) *</label>
        <select
          value={form.receiverId}
          onChange={e => setForm(f => ({ ...f, receiverId: e.target.value }))}
          style={{
            ...inputStyle,
            background: '#1e2a3a',
            color: '#e2e8f0',
            cursor: 'pointer',
            appearance: 'auto',
          }}
        >
          <option value="" style={{ background: '#1e2a3a', color: '#94a3b8' }}>— Select a driver —</option>
          {contacts.map(c => (
            <option key={c.id} value={c.id} style={{ background: '#1e2a3a', color: '#e2e8f0' }}>{c.name}  —  {c.email}</option>
          ))}
          {contacts.length === 0 && <option disabled style={{ background: '#1e2a3a', color: '#64748b' }}>Loading drivers…</option>}
        </select>
      </div>

      {/* Priority */}
      <div style={{ marginBottom: 12 }}>
        <label style={labelStyle}>Priority</label>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {Object.entries(PRIORITY_META).map(([key, m]) => (
            <button
              key={key}
              onClick={() => setForm(f => ({ ...f, priority: key }))}
              style={{
                background: form.priority === key ? m.bg : 'transparent',
                border: `1px solid ${form.priority === key ? m.color : 'var(--border, #1e2a3a)'}`,
                borderRadius: 6, padding: '5px 12px', cursor: 'pointer', fontSize: 12,
                fontWeight: 600, color: form.priority === key ? m.color : 'var(--text-muted, #64748b)',
                transition: 'all 0.15s',
              }}
            >
              {m.icon} {m.label}
            </button>
          ))}
        </div>
      </div>

      {/* Subject */}
      <div style={{ marginBottom: 10 }}>
        <label style={labelStyle}>Subject *</label>
        <input
          value={form.subject}
          onChange={e => setForm(f => ({ ...f, subject: e.target.value }))}
          placeholder="e.g. Route update for tomorrow"
          maxLength={100}
          style={inputStyle}
        />
      </div>

      {/* Body */}
      <div style={{ marginBottom: 16 }}>
        <label style={{ ...labelStyle, display: 'flex', justifyContent: 'space-between' }}>
          <span>Message *</span>
          <span style={{ color: form.body.length > 450 ? '#ef4444' : 'var(--text-muted, #64748b)', fontWeight: 400 }}>
            {form.body.length}/500
          </span>
        </label>
        <textarea
          value={form.body}
          onChange={e => setForm(f => ({ ...f, body: e.target.value }))}
          rows={4}
          maxLength={500}
          placeholder="Type your message to the driver…"
          style={{ ...inputStyle, resize: 'vertical', lineHeight: 1.6 }}
        />
      </div>

      {/* Actions */}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button
          onClick={() => setForm({ receiverId: '', subject: '', body: '', priority: 'normal' })}
          style={{ background: 'rgba(255,255,255,0.07)', border: 'none', borderRadius: 8, color: 'var(--text-secondary, #94a3b8)', padding: '10px 18px', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}
        >
          Clear
        </button>
        <button
          onClick={handleSend}
          disabled={sending}
          style={{
            background: form.priority === 'critical' ? '#dc2626' : form.priority === 'high' ? '#d97706' : '#2563eb',
            border: 'none', borderRadius: 8, color: '#fff',
            padding: '10px 22px', cursor: sending ? 'not-allowed' : 'pointer',
            fontSize: 13, fontWeight: 700, opacity: sending ? 0.6 : 1,
            display: 'flex', alignItems: 'center', gap: 6, transition: 'all 0.15s',
          }}
        >
          {sending ? <><span style={spinStyle} /> Sending…</> : <>📤 Send Message</>}
        </button>
      </div>
    </div>
  );

  // ── SENT TAB ──────────────────────────────────────────────────────────────
  const renderSent = () => (
    <div style={{ padding: '14px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ fontSize: 11, color: 'var(--text-muted, #64748b)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.6 }}>
          Your sent messages ({sentMsgs.length})
        </div>
        <button onClick={loadSent} disabled={loadingSent} style={ghostBtnStyle}>
          {loadingSent ? '…' : '↻ Refresh'}
        </button>
      </div>
      {loadingSent && sentMsgs.length === 0
        ? <EmptyState icon="⏳" text="Loading…" />
        : sentMsgs.length === 0
          ? <EmptyState icon="📭" text="No sent messages yet." sub="Use Compose to send a message to a driver." />
          : sentMsgs.map(msg => <MessageCard key={msg.id} msg={msg} isSent onDelete={deleteSent} />)
      }
    </div>
  );

  // ── INCOMING TAB ──────────────────────────────────────────────────────────
  const renderIncoming = () => (
    <div style={{ padding: '14px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ fontSize: 11, color: 'var(--text-muted, #64748b)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.6 }}>
          Messages from drivers ({incomingMsgs.length})
        </div>
        <button onClick={loadIncoming} disabled={loadingIn} style={ghostBtnStyle}>
          {loadingIn ? '…' : '↻ Refresh'}
        </button>
      </div>
      {loadingIn && incomingMsgs.length === 0
        ? <EmptyState icon="⏳" text="Loading…" />
        : incomingMsgs.length === 0
          ? <EmptyState icon="🔕" text="No incoming messages yet." sub="Messages from drivers will appear here in real time." />
          : incomingMsgs.map(msg => <MessageCard key={msg.id} msg={msg} isSent={false} onDelete={deleteIncoming} />)
      }
    </div>
  );

  // ── RENDER ────────────────────────────────────────────────────────────────
  return (
    <div className="card">
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
        <div style={{ fontWeight: 700, fontSize: 16 }}>💬 Direct Messaging</div>
        {unreadCount > 0 && (
          <span style={{ background: '#ef4444', color: '#fff', borderRadius: 20, padding: '2px 10px', fontSize: 11, fontWeight: 700, animation: 'pulse 1.5s infinite' }}>
            {unreadCount} new
          </span>
        )}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-muted, #64748b)', marginBottom: 14 }}>
        You send → driver's Inbox · Driver sends → your Inbox
      </div>

      {/* Tab bar */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--border, #1e2a3a)', marginBottom: 2 }}>
        {[
          { key: 'compose',  label: '✏️ Compose' },
          { key: 'sent',     label: `📤 Sent (${sentMsgs.length})` },
          { key: 'incoming', label: `📥 Inbox${unreadCount > 0 ? ` (${unreadCount})` : ''}` },
        ].map(({ key, label }) => (
          <button key={key} style={tabStyle(key)} onClick={() => handleTabChange(key)}>
            {label}
            {key === 'incoming' && unreadCount > 0 && (
              <span style={{ position: 'absolute', top: 4, right: -2, background: '#ef4444', borderRadius: '50%', width: 8, height: 8, animation: 'pulse 1.5s infinite' }} />
            )}
          </button>
        ))}
      </div>

      {activeTab === 'compose'  && renderCompose()}
      {activeTab === 'sent'     && renderSent()}
      {activeTab === 'incoming' && renderIncoming()}

      <style>{`
        @keyframes slideIn { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:translateY(0); } }
        @keyframes pulse   { 0%,100% { opacity:1; transform:scale(1); } 50% { opacity:0.6; transform:scale(1.3); } }
        @keyframes spin    { to { transform:rotate(360deg); } }
      `}</style>
    </div>
  );
};

export default CommunicationCenter;
