import React from 'react';

const ETAPanel = ({ eta, busNumber, isOnTrip }) => {
  if (!isOnTrip) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '32px' }}>
        <div style={{ fontSize: 40, marginBottom: 12 }}>🅿️</div>
        <div style={{ fontWeight: 600, color: 'var(--text-secondary)' }}>Bus is not on a trip</div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 4 }}>Tracking will begin when the driver starts the trip.</div>
      </div>
    );
  }

  if (!eta) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '32px' }}>
        <div className="spinner" style={{ margin: '0 auto 12px' }} />
        <div style={{ color: 'var(--text-secondary)' }}>Calculating ETA...</div>
      </div>
    );
  }

  return (
    <div className="card">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
        <div style={{ fontWeight: 700, fontSize: 16 }}>Arrival Estimates</div>
        <span className="badge badge-success">🟢 Live</span>
      </div>

      {/* Next stop highlight */}
      {eta.nextStop && (
        <div style={{ background: 'rgba(59,130,246,0.1)', border: '1px solid rgba(59,130,246,0.3)', borderRadius: 10, padding: '14px 16px', marginBottom: 16 }}>
          <div style={{ fontSize: 12, color: 'var(--accent)', fontWeight: 600, marginBottom: 4, textTransform: 'uppercase', letterSpacing: '0.05em' }}>Next Stop</div>
          <div style={{ fontWeight: 700, fontSize: 18 }}>{eta.nextStop.stopName}</div>
          <div style={{ display: 'flex', gap: 20, marginTop: 8 }}>
            <div>
              <div style={{ fontSize: 24, fontWeight: 700, color: 'var(--accent)' }}>{eta.nextStop.etaMinutes}</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>minutes away</div>
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 600 }}>{new Date(eta.nextStop.etaTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>arrival time</div>
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 600 }}>{eta.nextStop.distanceKm} km</div>
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>distance</div>
            </div>
          </div>
        </div>
      )}

      {/* All stops timeline */}
      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 10, textTransform: 'uppercase', letterSpacing: '0.05em' }}>All Stops</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
        {eta.allStops?.map((stop, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'flex-start', gap: 12, paddingBottom: i < eta.allStops.length - 1 ? 0 : 0 }}>
            {/* Timeline line */}
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 20, flexShrink: 0 }}>
              <div style={{ width: 10, height: 10, borderRadius: '50%', background: i === 0 ? 'var(--accent)' : 'var(--border)', border: i === 0 ? '2px solid var(--accent)' : '2px solid var(--text-muted)', marginTop: 6, flexShrink: 0 }} />
              {i < eta.allStops.length - 1 && <div style={{ width: 2, height: 36, background: 'var(--border)', marginTop: 2 }} />}
            </div>
            <div style={{ flex: 1, paddingBottom: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ fontWeight: i === 0 ? 600 : 400, color: i === 0 ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{stop.stopName}</div>
                <div style={{ display: 'flex', gap: 12, fontSize: 13 }}>
                  <span style={{ color: 'var(--text-muted)' }}>{stop.etaMinutes} min</span>
                  <span style={{ color: i === 0 ? 'var(--accent)' : 'var(--text-secondary)', fontWeight: 500 }}>
                    {new Date(stop.etaTime).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 8, textAlign: 'right' }}>
        Updated {eta.calculatedAt ? new Date(eta.calculatedAt).toLocaleTimeString() : 'just now'}
      </div>
    </div>
  );
};

export default ETAPanel;
