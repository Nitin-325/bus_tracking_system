import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';

// Pages
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import StudentDashboard from './pages/StudentDashboard';
import AdminDashboard from './pages/AdminDashboard';
import DriverPanel from './pages/DriverPanel';
import BusRoutePage from './pages/BusRoutePage';
import AttendancePage from './pages/AttendancePage';
import NotFoundPage from './pages/NotFoundPage';
import BusSimulationPage from './pages/BusSimulationPage';

// FCM
import { requestNotificationPermission } from './services/firebase';
import { authAPI } from './services/api';

// ── Protected Route ──────────────────────────────────────────────────────────
const ProtectedRoute = ({ children, allowedRoles }) => {
  const { user, isAuthenticated, loading } = useAuth();
  if (loading) return <div className="loading-screen"><div className="spinner" /></div>;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (allowedRoles && !allowedRoles.includes(user?.role)) return <Navigate to="/" replace />;
  return children;
};

// ── Role-based redirect ──────────────────────────────────────────────────────
const RoleRedirect = () => {
  const { user } = useAuth();
  if (user?.role === 'admin') return <Navigate to="/admin" replace />;
  if (user?.role === 'driver') return <Navigate to="/driver" replace />;
  return <Navigate to="/student" replace />;
};

// ── FCM Token Registration ────────────────────────────────────────────────────
const FCMRegistrar = () => {
  const { isAuthenticated } = useAuth();
  useEffect(() => {
    if (!isAuthenticated) return;
    requestNotificationPermission().then(async (token) => {
      if (token) {
        try { await authAPI.updateFcmToken(token); } catch {}
      }
    });
  }, [isAuthenticated]);
  return null;
};

// ── App ───────────────────────────────────────────────────────────────────────
const AppContent = () => {
  return (
    <>
      <FCMRegistrar />
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: { background: '#1e293b', color: '#f1f5f9', border: '1px solid #334155' },
          success: { iconTheme: { primary: '#22c55e', secondary: '#f1f5f9' } },
          error: { iconTheme: { primary: '#ef4444', secondary: '#f1f5f9' } },
        }}
      />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/" element={<ProtectedRoute><RoleRedirect /></ProtectedRoute>} />
        <Route path="/student" element={<ProtectedRoute allowedRoles={['student']}><StudentDashboard /></ProtectedRoute>} />
        <Route path="/student/route/:routeId" element={<ProtectedRoute allowedRoles={['student']}><BusRoutePage /></ProtectedRoute>} />
        <Route path="/student/attendance" element={<ProtectedRoute allowedRoles={['student']}><AttendancePage /></ProtectedRoute>} />
        <Route path="/admin" element={<ProtectedRoute allowedRoles={['admin']}><AdminDashboard /></ProtectedRoute>} />
        <Route path="/driver" element={<ProtectedRoute allowedRoles={['driver']}><DriverPanel /></ProtectedRoute>} />
        <Route path="/admin/simulation" element={<ProtectedRoute allowedRoles={['admin']}><BusSimulationPage /></ProtectedRoute>} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  );
};

const App = () => (
  <BrowserRouter>
    <AuthProvider>
      <SocketProvider>
        <AppContent />
      </SocketProvider>
    </AuthProvider>
  </BrowserRouter>
);

export default App;
