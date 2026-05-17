// BusRoutePage.js
import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import Sidebar from '../components/common/Sidebar';
import LiveMap from '../components/map/LiveMap';
import { routeAPI, locationAPI } from '../services/api';
import toast from 'react-hot-toast';

const BusRoutePage = () => {
  const { routeId } = useParams();
  const [route, setRoute] = useState(null);
  const [buses, setBuses] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        const [routeRes, busesRes] = await Promise.all([
          routeAPI.getOne(routeId),
          locationAPI.getAllBusesOnRoute(routeId),
        ]);
        setRoute(routeRes.data.data.route);
        setBuses(busesRes.data.data.buses);
      } catch { toast.error('Failed to load route'); }
      finally { setLoading(false); }
    };
    load();
  }, [routeId]);

  return (
    <div className="app-layout">
      <Sidebar />
      <main className="main-content">
        <div className="page-header">
          <h1 className="page-title">{route?.routeName || 'Route Details'}</h1>
          <p className="page-subtitle">{route?.routeNumber} • {route?.startTime} – {route?.endTime}</p>
        </div>
        {loading ? <div className="spinner" style={{ margin: '60px auto' }} /> : (
          <LiveMap buses={buses} stops={route?.stops || []} height="500px" />
        )}
      </main>
    </div>
  );
};

export default BusRoutePage;
