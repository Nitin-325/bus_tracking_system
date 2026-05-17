import axios from 'axios';

const API = axios.create({
  baseURL: process.env.REACT_APP_API_URL || 'http://localhost:5000/api',
  timeout: 15_000,
  headers: { 'Content-Type': 'application/json' },
});

// Attach JWT on every request
API.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  },
  (error) => Promise.reject(error)
);

// Global 401 handler — avoid redirect loop on the login page itself
API.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && !window.location.pathname.includes('/login')) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

// ── Auth ──────────────────────────────────────────────────────────────────────
export const authAPI = {
  register: (data) => API.post('/auth/register', data),
  login: (data) => API.post('/auth/login', data),
  getMe: () => API.get('/auth/me'),
  updateFcmToken: (fcmToken) => API.patch('/auth/update-fcm-token', { fcmToken }),
  changePassword: (data) => API.patch('/auth/change-password', data),
};

// ── Buses ─────────────────────────────────────────────────────────────────────
export const busAPI = {
  getAll: (params) => API.get('/buses', { params }),
  getOne: (id) => API.get(`/buses/${id}`),
  create: (data) => API.post('/buses', data),
  update: (id, data) => API.patch(`/buses/${id}`, data),
  delete: (id) => API.delete(`/buses/${id}`),
  assignDriver: (id, driverId) => API.patch(`/buses/${id}/assign-driver`, { driverId }),
  autoAssign: () => API.post('/buses/auto-assign'),
};

// ── Routes ────────────────────────────────────────────────────────────────────
export const routeAPI = {
  getAll: () => API.get('/routes'),
  getOne: (id) => API.get(`/routes/${id}`),
  create: (data) => API.post('/routes', data),
  update: (id, data) => API.patch(`/routes/${id}`, data),
  delete: (id) => API.delete(`/routes/${id}`),
};

// ── Locations ─────────────────────────────────────────────────────────────────
export const locationAPI = {
  updateLocation: (data) => API.post('/locations/update', data),
  getLiveBusLocation: (busId) => API.get(`/locations/bus/${busId}/live`),
  getBusHistory: (busId, date) => API.get(`/locations/bus/${busId}/history`, { params: { date } }),
  getAllBusesOnRoute: (routeId) => API.get(`/locations/route/${routeId}/all-buses`),
};

// ── Notifications ─────────────────────────────────────────────────────────────
export const notificationAPI = {
  getAll:          ()       => API.get('/notifications'),
  getUnread:       ()       => API.get('/notifications/unread'),
  send:            (data)   => API.post('/notifications/send', data),
  sendDelayAlert:  (data)   => API.post('/notifications/delay-alert', data),
  sendEmergency:   (data)   => API.post('/notifications/emergency', data),
  sendToRoute:     (routeId, data) => API.post(`/notifications/route/${routeId}`, data),
  sendToBus:       (busId, data)   => API.post(`/notifications/bus/${busId}`, data),
  markRead:        (id)     => API.patch(`/notifications/${id}/read`),
  markAllRead:     ()       => API.patch('/notifications/read-all'),
  delete:          (id)     => API.delete(`/notifications/${id}`),
  schedule:        (data)   => API.post('/notifications/schedule', data),
  getStats:        ()       => API.get('/notifications/stats'),
};

// ── Attendance ────────────────────────────────────────────────────────────────
export const attendanceAPI = {
  checkIn: (data) => API.post('/attendance/check-in', data),
  checkOut: (data) => API.post('/attendance/check-out', data),
  getMyHistory: (params) => API.get('/attendance/my-history', { params }),
  getBusAttendance: (busId, date) => API.get(`/attendance/bus/${busId}`, { params: { date } }),
};

// ── Admin ─────────────────────────────────────────────────────────────────────
export const adminAPI = {
  getStats: () => API.get('/admin/stats'),
  getUsers: (params) => API.get('/admin/users', { params }),
  toggleUserStatus: (id) => API.patch(`/admin/users/${id}/toggle-status`),
};

// ── Driver ────────────────────────────────────────────────────────────────────
export const driverAPI = {
  getMyBus:         () => API.get('/driver/my-bus'),
  getMyRoute:       () => API.get('/driver/my-route'),
  getTripStats:     () => API.get('/driver/trip-stats'),
  startTrip:        () => API.post('/driver/start-trip'),
  pauseTrip:        () => API.post('/driver/pause-trip'),
  endTrip:          () => API.post('/driver/end-trip'),
  updateStopStatus: (data) => API.post('/driver/stop-status', data),
  emergency:        (data) => API.post('/driver/emergency', data),
};

export default API;

// Appended: update home stop
// (add to authAPI object above, this is a standalone export for convenience)
export const studentAPI = {
  updateHomeStop: (data) => API.patch('/auth/update-home-stop', data),
};

// ── Messages (direct driver ↔ admin messaging) ────────────────────────────────
export const messageAPI = {
  send:            (data)   => API.post('/messages/send', data),
  getSent:         ()       => API.get('/messages/sent'),
  getIncoming:     ()       => API.get('/messages/incoming'),
  getAdmins:       ()       => API.get('/messages/contacts/admins'),
  getDrivers:      ()       => API.get('/messages/contacts/drivers'),
  markRead:        (id)     => API.patch(`/messages/${id}/read`),
  markAllRead:     ()       => API.patch('/messages/read-all'),
  delete:          (id)     => API.delete(`/messages/${id}`),
};
