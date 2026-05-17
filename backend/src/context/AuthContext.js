import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authAPI } from '../services/api';
import toast from 'react-hot-toast';

const AuthContext = createContext(null);

const safeParseUser = () => {
  try { return JSON.parse(localStorage.getItem('user')); } catch { return null; }
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(safeParseUser);
  const [token, setToken] = useState(() => localStorage.getItem('token'));
  const [loading, setLoading] = useState(true);

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    localStorage.removeItem('token');
    localStorage.removeItem('user');
  }, []);

  // Verify token on mount — refresh user data from server
  useEffect(() => {
    if (!token) { setLoading(false); return; }
    let cancelled = false;
    authAPI.getMe()
      .then(({ data }) => {
        if (cancelled) return;
        setUser(data.data.user);
        localStorage.setItem('user', JSON.stringify(data.data.user));
      })
      .catch(() => { if (!cancelled) logout(); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const persist = useCallback((data) => {
    setToken(data.token);
    setUser(data.data.user);
    localStorage.setItem('token', data.token);
    localStorage.setItem('user', JSON.stringify(data.data.user));
    return data.data.user;
  }, []);

  // login accepts the full form object {email, password, role, passkey}
  const login = useCallback(async (formData) => {
    const { data } = await authAPI.login(formData);
    return persist(data);
  }, [persist]);

  // register accepts the full form object
  const register = useCallback(async (formData) => {
    const { data } = await authAPI.register(formData);
    return persist(data);
  }, [persist]);

  const logoutWithToast = useCallback(() => {
    logout();
    toast.success('Logged out successfully');
  }, [logout]);

  const updateUser = useCallback((updates) => {
    setUser((prev) => {
      const updated = { ...prev, ...updates };
      localStorage.setItem('user', JSON.stringify(updated));
      return updated;
    });
  }, []);

  return (
    <AuthContext.Provider value={{
      user,
      token,
      loading,
      isAuthenticated: !!token,
      login,
      register,
      logout: logoutWithToast,
      updateUser,
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
