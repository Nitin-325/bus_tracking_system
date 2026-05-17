import axios from 'axios';

const API = axios.create({
  baseURL: process.env.REACT_APP_API_URL || 'http://localhost:5000/api',
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

// Attach JWT token on every request
API.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  },
  (error) => Promise.reject(error)
);

// Handle 401 globally - redirect to login
API.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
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
  getAll: () => API.get('/notifications'),
  send: (data) => API.post('/notifications/send', data),
  sendDelayAlert: (data) => API.post('/notifications/delay-alert', data),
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
  getMyBus: () => API.get('/driver/my-bus'),
  startTrip: () => API.post('/driver/start-trip'),
  endTrip: () => API.post('/driver/end-trip'),
  emergency: (data) => API.post('/driver/emergency', data),
};

// ── Messages (direct driver ↔ admin) ──────────────────────────────────────────
export const messageAPI = {
  getInbox:         ()     => API.get('/messages/inbox'),
  getIncoming:      ()     => API.get('/messages/incoming'),
  getSent:          ()     => API.get('/messages/sent'),
  send:             (data) => API.post('/messages/send', data),
  markRead:         (id)   => API.patch(`/messages/${id}/read`),
  markAllRead:      ()     => API.patch('/messages/read-all'),
  deleteMsg:        (id)   => API.delete(`/messages/${id}`),
  getAdmins:        ()     => API.get('/messages/contacts/admins'),
  getDrivers:       ()     => API.get('/messages/contacts/drivers'),
};

export default API;
