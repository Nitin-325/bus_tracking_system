import React, { createContext, useContext, useEffect, useRef, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
import { useAuth } from './AuthContext';

const SocketContext = createContext(null);

export const SocketProvider = ({ children }) => {
  const { token, isAuthenticated } = useAuth();
  const socketRef = useRef(null);
  const [socket, setSocket] = useState(null);   // FIX: reactive state so consumers re-render
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!isAuthenticated || !token) return;

    const socketInstance = io(process.env.REACT_APP_SOCKET_URL || 'http://localhost:5000', {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
    });

    socketInstance.on('connect', () => {
      setConnected(true);
      setSocket(socketInstance);
    });
    socketInstance.on('disconnect', () => {
      setConnected(false);
    });
    socketInstance.on('connect_error', (err) => {
      if (process.env.NODE_ENV !== 'production') {
        console.warn('Socket connect error:', err.message);
      }
    });

    socketRef.current = socketInstance;
    setSocket(socketInstance);

    return () => {
      socketInstance.disconnect();
      socketRef.current = null;
      setSocket(null);
      setConnected(false);
    };
  }, [isAuthenticated, token]);

  const subscribeToBus = useCallback((busId) => socketRef.current?.emit('subscribe_bus', busId), []);
  const unsubscribeFromBus = useCallback((busId) => socketRef.current?.emit('unsubscribe_bus', busId), []);

  return (
    <SocketContext.Provider value={{
      socket,
      connected,
      subscribeToBus,
      unsubscribeFromBus,
    }}>
      {children}
    </SocketContext.Provider>
  );
};

export const useSocket = () => {
  const ctx = useContext(SocketContext);
  if (!ctx) throw new Error('useSocket must be used within SocketProvider');
  return ctx;
};
