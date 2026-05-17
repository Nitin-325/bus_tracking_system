/**
 * DriverCommunications.jsx
 * Full messaging panel for drivers:
 *  - Compose: send direct message to any admin
 *  - Sent: view all messages sent by this driver
 *  - Incoming: messages from admin (+ live real-time via socket)
 */
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { messageAPI, notificationAPI } from '../../services/api';
import toast from 'react-hot-toast';
import { useSocket } from '../../context/SocketContext';

// ── helpers ───────────────────────────────────────────────────────────────────
const fmtTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const diffMs = now - d;
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffMins < 1440) return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
};

const PRIORITY_COLORS = {
  low:      { bg: 'rgba(34,197,94,0.1)',  border: 'rgba(34,197,94,0.3)',  text: '#22c55e',  icon: '💬' },
  normal:   { bg: 'rgba(59,130,246,0.1)', border: 'rgba(59,130,246,0.3)', text: '#60a5fa',  icon: '📩' },
  high:     { bg: 'rgba(245,158,11,0.1)', border: 'rgba(245,158,11,0.3)', text: '#f59e0b',  icon: '⚠️' },
  critical: { bg: 'rgba(239,68,68,0.12)', border: 'rgba(239,68,68,0.35)', text: '#ef4444',  icon: '🚨' },
};

// ── MessageBubble ─────────────────────────────────────────────────────────────
const MessageBubble = ({ msg, isSent, onDelete }) => {
  const p  = PRIORITY_COLORS[msg.priority] || PRIORITY_COLORS.normal;
  const roleLabel = msg.sender?.role === 'admin' ? '🔑 Admin'
                  : msg.sender?.role === 'driver' ? '🚌 Driver'
                  : msg.receiver?.role === 'admin' ? '→ 🔑 Admin'
                  : '→ User';

  return (
    <div style={{
      background: p.bg,
      border: `1px solid ${p.border}`,
      borderLeft: `3px solid ${p.text}`,
      borderRadius: 10,
      padding: '12px 14px',
      marginBottom: 10,
      animation: 'slideUp 0.25s ease',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          {/* Header row */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, fontWeight: 700, color: '#fff' }}>{msg.subject}</span>
            <span style={{
              background: p.border, color: p.text, borderRadius: 20,
              padding: '1px 8px', fontSize: 10, fontWeight: 700,
            }}>
              {p.icon} {(msg.priority || 'normal').toUpperCase()}
            </span>
          </div>
          {/* Body */}
          <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.75)', lineHeight: 1.55, marginBottom: 8 }}>
            {msg.body}
          </div>
          {/* Meta row */}
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 11, color: 'rgba(255,255,255,0.38)' }}>
            {isSent
              ? <span>📤 To: <b style={{ color: 'rgba(255,255,255,0.55)' }}>{msg.receiver?.name || 'Admin'}</b> ({msg.receiver?.role})</span>
              : <span>📥 From: <b style={{ color: 'rgba(255,255,255,0.55)' }}>{msg.sender?.name || 'Admin'}</b> ({roleLabel})</span>
            }
            <span>🕐 {fmtTime(msg.createdAt)}</span>
            {!isSent && !msg.isRead && (
              <span style={{ background: '#3b82f6', color: '#fff', borderRadius: 20, padding: '1px 7px', fontSize: 10, fontWeight: 700 }}>NEW</span>
            )}
          </div>
        </div>
        {onDelete && (
          <button
            onClick={() => onDelete(msg.id)}
            style={{ background: 'none', border: 'none', color: 'rgba(255,255,255,0.25)', cursor: 'pointer', fontSize: 16, padding: '0 2px', flexShrink: 0, lineHeight: 1, transition: 'color 0.15s' }}
            title="Delete"
          >×</button>
        )}
      </div>
    </div>
  );
};

// ── Quick Alert Buttons ───────────────────────────────────────────────────────
const QuickAlertBtn = ({ icon, label, color, onClick, disabled }) => (
  <button
    onClick={onClick}
    disabled={disabled}
    style={{
      background: `${color}18`,
      border: `1px solid ${color}50`,
      borderRadius: 9,
      color,
      padding: '9px 14px',
      fontSize: 13,
      fontWeight: 600,
      cursor: disabled ? 'not-allowed' : 'pointer',
      display: 'flex',
      alignItems: 'center',
      gap: 6,
      opacity: disabled ? 0.5 : 1,
      transition: 'all 0.15s',
    }}
  >
    <span>{icon}</span> {label}
  </button>
);

// ═════════════════════════════════════════════════════════════════════════════
// Main DriverCommunications Component
// Props:
//   driverBusId — bus id of this driver
// ═════════════════════════════════════════════════════════════════════════════
const DriverCommunications = ({ driverBusId }) => {
  const { socket } = useSocket();

  // Tab state
  const [activeTab, setActiveTab] = useState('compose');

  // Compose form
  const [form, setForm]         = useState({ receiverId: '', subject: '', body: '', priority: 'normal' });
  const [sending, setSending]   = useState(false);
  const [admins, setAdmins]     = useState([]);

  // Message lists
  const [sentMsgs, setSentMsgs]       = useState([]);
  const [incomingMsgs, setIncomingMsgs] = useState([]);
  const [loadingSent, setLoadingSent]   = useState(false);
  const [loadingIn,   setLoadingIn]     = useState(false);
  const [unreadCount, setUnreadCount]   = useState(0);

  // Track IDs we've already shown to prevent duplicates from socket+fetch
  const seenIds = useRef(new Set());

  // ── Load admin contacts ───────────────────────────────────────────────────
  useEffect(() => {
    messageAPI.getAdmins()
      .then(r => setAdmins(r.data?.data?.admins || []))
      .catch(() => {});
  }, []);

  // ── Load sent messages ────────────────────────────────────────────────────
  const loadSent = useCallback(async () => {
    setLoadingSent(true);
    try {
      const r = await messageAPI.getSent();
      const msgs = r.data?.data?.messages || [];
      setSentMsgs(msgs);
    } catch { /* silent */ }
    finally { setLoadingSent(false); }
  }, []);

  // ── Load incoming messages ────────────────────────────────────────────────
  const loadIncoming = useCallback(async () => {
    setLoadingIn(true);
    try {
      const r = await messageAPI.getIncoming();
      const msgs = r.data?.data?.messages || [];
      // Add new messages not already shown
      setIncomingMsgs(prev => {
        const prevIds = new Set(prev.map(m => m.id));
        const fresh = msgs.filter(m => !prevIds.has(m.id));
        fresh.forEach(m => seenIds.current.add(m.id));
        return [...fresh, ...prev];
      });
      const unread = msgs.filter(m => !m.isRead).length;
      setUnreadCount(unread);
    } catch { /* silent */ }
    finally { setLoadingIn(false); }
  }, []);

  // Initial load
  useEffect(() => {
    loadSent();
    loadIncoming();
  }, [loadSent, loadIncoming]);

  // Poll for new incoming every 30s
  useEffect(() => {
    const interval = setInterval(loadIncoming, 30000);
    return () => clearInterval(interval);
  }, [loadIncoming]);

  // ── Real-time incoming via socket ────────────────────────────────────────
  useEffect(() => {
    if (!socket) return;

    const onNewMessage = (data) => {
      const msg = data?.message;
      if (!msg) return;
      // Only add if it's TO this driver (incoming from admin)
      if (seenIds.current.has(msg.id)) return;
      seenIds.current.add(msg.id);

      setIncomingMsgs(prev => [msg, ...prev]);
      setUnreadCount(c => c + 1);
      toast(`📩 ${msg.sender?.name || 'Admin'}: ${msg.subject}`, {
        icon: '💬',
        duration: 6000,
        style: { background: '#1e293b', color: '#fff', border: '1px solid #3b82f6' },
      });
    };

    socket.on('new_message', onNewMessage);
    return () => socket.off('new_message', onNewMessage);
  }, [socket]);

  // ── Quick alerts to students (via notificationAPI) ────────────────────────
  const sendQuickAlert = useCallback(async (type) => {
    const configs = {
      delay:     { title: 'Bus Running Late',       body: 'Your bus is running behind schedule. ETA updated shortly.', priority: 'high' },
      arriving:  { title: '🚌 Bus Approaching Stop', body: 'Bus is approaching your stop. Please be ready in 2 minutes.', priority: 'normal' },
      breakdown: { title: '🚨 Bus Breakdown',        body: 'Bus has broken down. Emergency services contacted. Please contact school.', priority: 'critical' },
    };
    const cfg = configs[type];
    setSending(true);
    try {
      if (type === 'breakdown') {
        await notificationAPI.sendEmergency({ message: cfg.body, busNumber: driverBusId ? String(driverBusId) : undefined });
      } else {
        await notificationAPI.sendDelayAlert({ busId: driverBusId, delayMinutes: type === 'arriving' ? -1 : 10, reason: `[${cfg.title}] ${cfg.body}` });
      }
      socket?.emit('driver_notification', { type, title: cfg.title, body: cfg.body, busId: driverBusId, priority: cfg.priority });
      toast.success(`✅ Alert sent to students!`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to send alert');
    } finally {
      setSending(false);
    }
  }, [driverBusId, socket]);

  // ── Send direct message to admin ──────────────────────────────────────────
  const handleSend = async () => {
    if (!form.receiverId) return toast.error('Select an admin to message');
    if (!form.subject.trim()) return toast.error('Subject is required');
    if (!form.body.trim()) return toast.error('Message body is required');

    setSending(true);
    try {
      const res = await messageAPI.send({
        receiverId: form.receiverId,
        subject: form.subject.trim(),
        body: form.body.trim(),
        priority: form.priority,
        type: 'general',
      });
      const newMsg = res.data?.data?.message;
      if (newMsg) setSentMsgs(prev => [newMsg, ...prev]);
      toast.success('✅ Message sent to admin!');
      setForm({ receiverId: '', subject: '', body: '', priority: 'normal' });
      setActiveTab('sent');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to send message');
    } finally {
      setSending(false);
    }
  };

  // ── Mark all incoming as read when tab opened ─────────────────────────────
  const handleTabChange = (tab) => {
    setActiveTab(tab);
    if (tab === 'incoming' && unreadCount > 0) {
      messageAPI.markAllRead().catch(() => {});
      setIncomingMsgs(prev => prev.map(m => ({ ...m, isRead: true })));
      setUnreadCount(0);
    }
  };

  // ── Delete handlers ───────────────────────────────────────────────────────
  const deleteSent = async (id) => {
    try {
      await messageAPI.delete(id);
      setSentMsgs(prev => prev.filter(m => m.id !== id));
    } catch { toast.error('Failed to delete'); }
  };
  const deleteIncoming = async (id) => {
    try {
      await messageAPI.delete(id);
      setIncomingMsgs(prev => prev.filter(m => m.id !== id));
    } catch { toast.error('Failed to delete'); }
  };

  // ── Tab style ─────────────────────────────────────────────────────────────
  const tabStyle = (tab) => ({
    background: 'none',
    border: 'none',
    borderBottom: activeTab === tab ? '2px solid #60a5fa' : '2px solid transparent',
    color: activeTab === tab ? '#60a5fa' : 'rgba(255,255,255,0.4)',
    cursor: 'pointer',
    fontFamily: 'inherit',
    fontSize: 13,
    fontWeight: 600,
    padding: '10px 16px',
    marginBottom: -1,
    transition: 'all 0.15s',
    position: 'relative',
  });

  // ─────────────────────────────────────────────────────────────────────────
  // COMPOSE TAB
  // ─────────────────────────────────────────────────────────────────────────
  const renderCompose = () => (
    <div style={{ padding: '16px 0 4px' }}>

      {/* Quick student alerts */}
      <div style={{
        background: 'rgba(255,255,255,0.03)',
        border: '1px solid rgba(255,255,255,0.08)',
        borderRadius: 12,
        padding: '14px 16px',
        marginBottom: 18,
      }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,0.35)', textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 10 }}>
          ⚡ Quick Alerts → Students
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <QuickAlertBtn icon="⏰" label="Running Late"     color="#f59e0b" onClick={() => sendQuickAlert('delay')}     disabled={sending} />
          <QuickAlertBtn icon="📍" label="Approaching Stop" color="#22c55e" onClick={() => sendQuickAlert('arriving')}  disabled={sending} />
          <QuickAlertBtn icon="🚨" label="Emergency"        color="#ef4444" onClick={() => sendQuickAlert('breakdown')} disabled={sending} />
        </div>
        <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.25)', marginTop: 8 }}>
          These broadcast instantly to all students on your route.
        </div>
      </div>

      {/* Divider */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.08)' }} />
        <span style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.8 }}>Direct Message to Admin</span>
        <div style={{ flex: 1, height: 1, background: 'rgba(255,255,255,0.08)' }} />
      </div>

      {/* Recipient */}
      <div style={{ marginBottom: 12 }}>
        <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,0.38)', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 5 }}>
          To (Admin) *
        </label>
        <select
          value={form.receiverId}
          onChange={e => setForm(f => ({ ...f, receiverId: e.target.value }))}
          style={{
            width: '100%',
            background: '#1e2a3a',
            border: '1px solid rgba(96,165,250,0.4)',
            borderRadius: 8,
            color: '#e2e8f0',
            padding: '10px 12px',
            fontSize: 13,
            cursor: 'pointer',
            outline: 'none',
            appearance: 'auto',
          }}
        >
          <option value="" style={{ background: '#1e2a3a', color: '#94a3b8' }}>— Select admin —</option>
          {admins.map(a => (
            <option key={a.id} value={a.id} style={{ background: '#1e2a3a', color: '#e2e8f0' }}>
              {a.name}  —  {a.email}
            </option>
          ))}
          {admins.length === 0 && (
            <option disabled style={{ background: '#1e2a3a', color: '#64748b' }}>Loading admins…</option>
          )}
        </select>
      </div>

      {/* Priority */}
      <div style={{ marginBottom: 12 }}>
        <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,0.38)', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 5 }}>
          Priority
        </label>
        <div style={{ display: 'flex', gap: 6 }}>
          {[
            { key: 'normal',   icon: '💬', label: 'Normal',   color: '#60a5fa' },
            { key: 'high',     icon: '⚠️',  label: 'High',     color: '#f59e0b' },
            { key: 'critical', icon: '🚨', label: 'Critical', color: '#ef4444' },
          ].map(({ key, icon, label, color }) => (
            <button
              key={key}
              onClick={() => setForm(f => ({ ...f, priority: key }))}
              style={{
                background: form.priority === key ? `${color}20` : 'transparent',
                border: `1px solid ${form.priority === key ? color : 'rgba(255,255,255,0.12)'}`,
                borderRadius: 7, padding: '6px 12px', cursor: 'pointer', fontSize: 12, fontWeight: 600,
                color: form.priority === key ? color : 'rgba(255,255,255,0.4)',
                transition: 'all 0.15s',
              }}
            >
              {icon} {label}
            </button>
          ))}
        </div>
      </div>

      {/* Subject */}
      <div style={{ marginBottom: 10 }}>
        <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,0.38)', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 5 }}>
          Subject *
        </label>
        <input
          value={form.subject}
          onChange={e => setForm(f => ({ ...f, subject: e.target.value }))}
          placeholder="e.g. Bus breakdown at Nehru Chowk"
          maxLength={100}
          style={{
            width: '100%', boxSizing: 'border-box',
            background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: 8, color: '#fff', padding: '10px 12px', fontSize: 13,
            outline: 'none',
          }}
        />
      </div>

      {/* Body */}
      <div style={{ marginBottom: 16 }}>
        <label style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700, color: 'rgba(255,255,255,0.38)', textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: 5 }}>
          <span>Message *</span>
          <span style={{ color: form.body.length > 400 ? '#ef4444' : 'rgba(255,255,255,0.3)' }}>{form.body.length}/500</span>
        </label>
        <textarea
          value={form.body}
          onChange={e => setForm(f => ({ ...f, body: e.target.value }))}
          rows={4}
          maxLength={500}
          placeholder="Type your message to the admin…"
          style={{
            width: '100%', boxSizing: 'border-box', resize: 'vertical',
            background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
            borderRadius: 8, color: '#fff', padding: '10px 12px', fontSize: 13, lineHeight: 1.6,
            outline: 'none',
          }}
        />
      </div>

      {/* Send button */}
      <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
        <button
          onClick={() => setForm({ receiverId: '', subject: '', body: '', priority: 'normal' })}
          style={{ background: 'rgba(255,255,255,0.07)', border: 'none', borderRadius: 8, color: 'rgba(255,255,255,0.55)', padding: '10px 18px', cursor: 'pointer', fontSize: 13, fontWeight: 600 }}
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
          {sending ? (
            <><span style={{ width: 12, height: 12, border: '2px solid rgba(255,255,255,0.4)', borderTopColor: '#fff', borderRadius: '50%', animation: 'spin 0.8s linear infinite', display: 'inline-block' }} /> Sending…</>
          ) : (
            <>📤 Send to Admin</>
          )}
        </button>
      </div>
    </div>
  );

  // ─────────────────────────────────────────────────────────────────────────
  // SENT TAB
  // ─────────────────────────────────────────────────────────────────────────
  const renderSent = () => (
    <div style={{ padding: '14px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.6 }}>
          Your sent messages ({sentMsgs.length})
        </div>
        <button
          onClick={loadSent}
          disabled={loadingSent}
          style={{ background: 'rgba(255,255,255,0.07)', border: 'none', borderRadius: 7, color: 'rgba(255,255,255,0.5)', padding: '5px 10px', cursor: 'pointer', fontSize: 11, fontWeight: 600 }}
        >
          {loadingSent ? '…' : '↻ Refresh'}
        </button>
      </div>

      {loadingSent && sentMsgs.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '28px 0', color: 'rgba(255,255,255,0.25)' }}>
          <div style={{ fontSize: 22, marginBottom: 8 }}>⏳</div>
          <div style={{ fontSize: 13 }}>Loading…</div>
        </div>
      ) : sentMsgs.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '32px 0', color: 'rgba(255,255,255,0.25)' }}>
          <div style={{ fontSize: 36, marginBottom: 10 }}>📭</div>
          <div style={{ fontSize: 13 }}>No sent messages yet.</div>
          <div style={{ fontSize: 12, marginTop: 4, color: 'rgba(255,255,255,0.18)' }}>Use Compose to send a message to an admin.</div>
        </div>
      ) : (
        sentMsgs.map(msg => (
          <MessageBubble key={msg.id} msg={msg} isSent onDelete={deleteSent} />
        ))
      )}
    </div>
  );

  // ─────────────────────────────────────────────────────────────────────────
  // INCOMING TAB
  // ─────────────────────────────────────────────────────────────────────────
  const renderIncoming = () => (
    <div style={{ padding: '14px 0' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ fontSize: 11, color: 'rgba(255,255,255,0.3)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.6 }}>
          Messages from admin ({incomingMsgs.length})
        </div>
        <button
          onClick={loadIncoming}
          disabled={loadingIn}
          style={{ background: 'rgba(255,255,255,0.07)', border: 'none', borderRadius: 7, color: 'rgba(255,255,255,0.5)', padding: '5px 10px', cursor: 'pointer', fontSize: 11, fontWeight: 600 }}
        >
          {loadingIn ? '…' : '↻ Refresh'}
        </button>
      </div>

      {loadingIn && incomingMsgs.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '28px 0', color: 'rgba(255,255,255,0.25)' }}>
          <div style={{ fontSize: 22, marginBottom: 8 }}>⏳</div>
          <div style={{ fontSize: 13 }}>Loading…</div>
        </div>
      ) : incomingMsgs.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '32px 0', color: 'rgba(255,255,255,0.25)' }}>
          <div style={{ fontSize: 36, marginBottom: 10 }}>🔕</div>
          <div style={{ fontSize: 13 }}>No messages from admin yet.</div>
          <div style={{ fontSize: 12, marginTop: 4, color: 'rgba(255,255,255,0.18)' }}>New messages will appear here in real time.</div>
        </div>
      ) : (
        incomingMsgs.map(msg => (
          <MessageBubble key={msg.id} msg={msg} isSent={false} onDelete={deleteIncoming} />
        ))
      )}
    </div>
  );

  // ─────────────────────────────────────────────────────────────────────────
  // RENDER
  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div style={{
      background: 'rgba(255,255,255,0.02)',
      border: '1px solid rgba(255,255,255,0.08)',
      borderRadius: 14,
      padding: '18px 20px',
    }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
        <div style={{ fontWeight: 800, fontSize: 16, color: '#fff', display: 'flex', alignItems: 'center', gap: 8 }}>
          💬 Communications
        </div>
        {unreadCount > 0 && (
          <span style={{
            background: '#ef4444', color: '#fff',
            borderRadius: 20, padding: '2px 10px',
            fontSize: 11, fontWeight: 700,
            animation: 'pulse 1.5s infinite',
          }}>
            {unreadCount} new
          </span>
        )}
      </div>
      <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.3)', marginBottom: 14 }}>
        Message admin directly · Send student alerts · View history
      </div>

      {/* Tab bar */}
      <div style={{ display: 'flex', borderBottom: '1px solid rgba(255,255,255,0.08)', marginBottom: 2 }}>
        {[
          { key: 'compose',  label: '✏️ Compose' },
          { key: 'sent',     label: `📤 Sent (${sentMsgs.length})` },
          { key: 'incoming', label: `📥 Inbox${unreadCount > 0 ? ` (${unreadCount})` : ''}` },
        ].map(({ key, label }) => (
          <button key={key} style={tabStyle(key)} onClick={() => handleTabChange(key)}>
            {label}
            {key === 'incoming' && unreadCount > 0 && (
              <span style={{
                position: 'absolute', top: 5, right: -1,
                width: 7, height: 7, borderRadius: '50%',
                background: '#ef4444',
                animation: 'pulse 1.5s infinite',
              }} />
            )}
          </button>
        ))}
      </div>

      {activeTab === 'compose'  && renderCompose()}
      {activeTab === 'sent'     && renderSent()}
      {activeTab === 'incoming' && renderIncoming()}

      <style>{`
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(8px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes pulse {
          0%, 100% { opacity: 1; transform: scale(1); }
          50%       { opacity: 0.6; transform: scale(1.3); }
        }
        @keyframes spin {
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
};

export default DriverCommunications;
