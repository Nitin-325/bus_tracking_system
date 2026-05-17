# 🚌 SSBT College Bus Tracking System (BusTrack)

A premium, production-ready full-stack real-time college bus tracking system with geofencing alerts, live path simulations, role-based student & driver dashboards, and automatic geographic proximity routing.

---

## 📁 Repository Structure

```
bus-tracking-system/
├── README.md (Comprehensive documentation & guide)
├── package-lock.json
│
├── backend/                    # Node.js + Express API
│   ├── src/
│   │   ├── config/             # Database (Sequelize) & Firebase
│   │   ├── controllers/        # Route logic (Auth, Bus, Route, Driver, etc.)
│   │   ├── middleware/         # JWT Auth, Errors, Rate Limiting
│   │   ├── models/             # Database Schemas (User, Bus, Route, etc.)
│   │   ├── routes/             # REST Endpoints
│   │   ├── services/           # Business Logic (ETA, Geofencing, FCM Push)
│   │   ├── socket/             # Real-time Socket.IO events
│   │   ├── seeds/              # Seed scripts (Jalgaon routes, locations)
│   │   ├── utils/              # Custom Winston logger, AppError
│   │   ├── app.js              # Express app initialization
│   │   └── server.js           # Server startup entry point
│   ├── package.json
│   └── .env.example
│
└── frontend/                   # React.js SPA Dashboard
    ├── src/
    │   ├── components/         # Reusable UI & custom Map wrappers
    │   │   ├── common/         # Sidebar navigation
    │   │   ├── map/            # LiveMap.js (Leaflet custom integration)
    │   │   └── dashboard/      # ETAPanel.js
    │   ├── context/            # Global state (AuthContext, SocketContext)
    │   ├── hooks/              # useBusTracking (Real-time socket listeners)
    │   ├── pages/              # Dashboard pages (Admin, Driver, Student)
    │   ├── services/           # Axios API Client & FCM registration
    │   ├── styles/             # global.css (Premium Dark Mode styling)
    │   ├── App.js              # Router & authentication gate
    │   └── index.js            # React mounting entry point
    ├── package.json
    └── .env.example
```

---

## 🚀 Core Features

### 👨‍🎓 Student Dashboard
- **Live Vehicle Tracking**: Real-time Leaflet map tracking of the assigned bus.
- **Dynamic ETAs**: Displays live calculated arrival time to your specific stop based on real-time vehicle speed and distance.
- **Automatic Attendance**: Check-in / check-out records on-board the bus.
- **Proximity Geofences**: Visualizes geofencing rings around stops, alerting students upon approach.

### 👨‍✈️ Driver Control Panel
- **Trip Controllers**: Easy start/end trip interface that opens location polling.
- **Automatic GPS Streamer**: Securely broadcasts device coordinates to the server every 5 seconds.
- **Safety Emergency Switch**: One-click distress trigger that flashes alerts across all Admin and Student screens.
- **Live Metrics**: Displays current speed, elapsed duration, and route progress.

### 👑 Admin Control Console
- **Unified Live Map**: Tracks all operating buses simultaneously.
- **Visual Route Builder**: Point-and-click Map to dynamically create routes, add stops, and specify scheduled timings.
- **Global Broadcasts**: Send direct FCM push notifications to all students or specific routes.
- **System Management**: CRUD controllers for Users (students, drivers, admins), Buses, and Routes.

---

## 📡 System Architecture & Real-Time Engine

### 🔄 Socket.IO Messaging Architecture
Real-time coordinates are streamed asynchronously using a multi-room architecture to optimize network performance:
- **`route:{routeId}`**: Broadcasts bus location, speed, and heading updates to all students enrolled on that route.
- **`bus:{busId}`**: Focused room for tracking single vehicles.
- **`admins`**: Real-time notifications for trip updates, speed violations, and emergency alerts.
- **`drivers`**: Real-time queue for dispatch instructions.

### 📍 Proximity Routing & Geofencing
- **Geographic Proximity (Haversine Formula)**: When a student signs up or changes their home location, the backend automatically loops through all active route stops, calculates physical distance, and assigns them to the **absolute nearest route and stop** (normalizing typos or spelling mismatches).
- **Proximity Cooldowns**: Geofencing engine uses cooldown metrics to prevent multi-firing notifications as the bus enters/exits stop boundaries.

---

## 💾 Database Schema (MySQL + Sequelize)

- **`User`**: Account identity, passwords (bcrypt-hashed), role-based attributes, FCM Token, and coordinates (`homeLocationLat`/`homeLocationLng`).
- **`Bus`**: Vehicle specs, capacity usage, assigned driver, assigned route, and `lastLocation` JSON properties.
- **`Route`**: Route name, number, color code, days of operation, and an array of `stops` JSON objects (`[{name, lat, lng, order, scheduledArrival}]`).
- **`Location`**: 30-day auto-expiring TTL log of GPS streams (used for playback history).
- **`Attendance`**: Daily records linking students to check-in/out stops, times, and verification methods.
- **`Notification`**: Broadcast history logs detailing delivery rate and status.

---

## ⚡ Setup & Quick Start Guide

### 🛠️ MySQL Database Preparation
1. **Start MySQL**:
   - **XAMPP**: Open XAMPP Control Panel and click **Start** next to MySQL.
   - **Command Line**: Run `net start MySQL` (Windows) or `brew services start mysql` (Mac).
2. **Create Database**: Open your SQL editor (phpMyAdmin, Workbench, etc.) and run:
   ```sql
   CREATE DATABASE bustrack;
   ```

### 🖥️ Backend Installation
1. Go to the backend folder:
   ```bash
   cd backend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Setup environment variables:
   ```bash
   cp .env.example .env
   ```
   *Edit `.env` and set your database connection, passwords, JWT secrets, and Firebase credentials.*
4. Start the server:
   ```bash
   npm run dev
   ```
   *The server runs on http://localhost:5000 and automatically creates the SQL tables.*

### 🌱 Seed Database (Adding Demo Data)
Once the backend server starts successfully and verifies the connection to the database, run this command in a new terminal in the `backend/` folder to populate the complete routes, buses, drivers, and 500+ test students:
```bash
node src/seeds/jalgaon.seed.js
node src/seeds/migrate_home_location.js
```

#### 🔑 Seeded Demo Accounts:
| Role | Email | Password | Extra Auth Info |
|---|---|---|---|
| **Admin** | `admin@ssbtcoet.com` | `Admin@1234` | Passkey: `3220051532005` |
| **Driver** | `driver1@ssbtcoet.com` | `Driver@1234` | Assigned to Route 1 / Bus 1 |
| **Student** | `student001@ssbtcoet.com` | `Student@1234` | Geo-aligned to Route 1 Stop |

*More mock credentials: Drivers `driver1` to `driver24`, Students `student001` to `student500`.*

### 🎨 Frontend Installation
1. Go to the frontend folder:
   ```bash
   cd frontend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start the application:
   ```bash
   npm start
   ```
   *The React app launches on http://localhost:3000.*

---

## 🗺️ Leaflet Map Integration (Free & Robust Mapping)
The system leverages a customized, high-performance **Leaflet Map Wrapper** (`LiveMap.js`) which operates completely independent of restricted Google Maps APIs:
- **CDN dynamic loader**: Bypasses npm version conflicts by dynamically fetching Leaflet assets.
- **Layer Control**: Admin/Users can toggle on the fly between **CartoDB Dark Matter** (matching the sleek dark dashboard theme), **Google Roadmap**, and **Google Satellite**.
- **Rotation Engine**: Automatically reads vehicle headings to rotate bus SVG markers in the direction of motion.
- **Smart Bounds**: Centers and zooms dynamically around active components, sanitizing coordinate streams to prevent any map rendering crashes.

---

## 📈 REST API Endpoints

### 🔑 Authentication (`/api/auth`)
- `POST /register` — Student/Driver registration
- `POST /login` — Standard credentials & Admin passkey validation
- `GET /me` — Retrieves current token payload
- `PATCH /update-fcm-token` — Updates Firebase Cloud Messaging token
- `PATCH /update-home-stop` — Updates home location and triggers route proximity re-assignment

### 🚌 Buses (`/api/buses`)
- `GET /` — List active buses and live coordinates
- `GET /:id` — Detailed vehicle information
- `POST /` [ADMIN] — Create new bus
- `PATCH /:id` [ADMIN] — Update specifications
- `DELETE /:id` [ADMIN] — Remove bus
- `PATCH /:id/assign-driver` [ADMIN] — Connects driver to bus

### 🗺️ Routes (`/api/routes`)
- `GET /` — List active paths
- `GET /:id` — Detailed stop listings
- `POST /` [ADMIN] — Dynamic route builder endpoint
- `PATCH /:id` [ADMIN] — Edit paths & stop details
- `DELETE /:id` [ADMIN] — Deactivate route

### 🛰️ Locations (`/api/locations`)
- `POST /update` [DRIVER] — Inbound GPS stream receiver
- `GET /bus/:busId/live` — Live single-bus location
- `GET /bus/:busId/history` — Historic 30-day path logs

### 🚏 Attendance (`/api/attendance`)
- `POST /check-in` — Register boarding stop
- `POST /check-out` — Register deboarding stop
- `GET /my-history` — Personal attendance logs

---

## 🧪 Testing & Verification

### Syntax Check
To test the backend files for compilation errors, execute:
```bash
cd backend
node --check src/server.js
```

### Production Build compilation
To build the optimized client-side SPA, run:
```bash
cd frontend
npm run build
```

---

## 🐛 Troubleshooting

| Common Error | Likely Cause | Solution |
|---|---|---|
| `SequelizeConnectionRefused` | MySQL server is stopped | Open XAMPP Control Panel and click Start next to MySQL, or run `net start MySQL` in cmd. |
| `Access denied for user 'root'` | Wrong MySQL credentials | Open `backend/.env` and update `DB_PASSWORD` and `DB_USER`. |
| `Unknown database 'bustrack'` | Missing initial database schema | Open your database engine and execute: `CREATE DATABASE bustrack;` then restart the backend. |
| Port `5000` is already in use | Stale node instance or conflict | Open `backend/.env` and configure `PORT=5001`. |

---

## 📄 License
This project is open-source and released under the [MIT License](https://opensource.org/licenses/MIT).
