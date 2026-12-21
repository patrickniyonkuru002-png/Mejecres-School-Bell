// frontend/src/api.js
export const API_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";
export const DEVICE_ID = "mejecres-bell-01";

// Parse "YYYY-MM-DDTHH:MM:SS" as Kigali wall-clock (returned as ms since epoch, but
// treated as wall-clock fields — we read them via getUTC* in the helpers below)
export function parseKigaliWallClock(iso) {
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  return Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
}

export function kigaliTimeStrFromMs(kMs) {
  const d = new Date(kMs);
  return d.toISOString().slice(11, 19);
}

export function kigaliDateStrFromMs(kMs) {
  const d = new Date(kMs);
  const days = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  const months = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  return `${days[d.getUTCDay()]}, ${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function kigaliMinutesFromMs(kMs) {
  const d = new Date(kMs);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}

export function secondsUntilKigaliHHMM(hhmm, nowKigaliMs) {
  const [h, m] = hhmm.split(":").map(Number);
  const targetMin = h * 60 + m;
  const nowD = new Date(nowKigaliMs);
  const nowMin = nowD.getUTCHours() * 60 + nowD.getUTCMinutes();
  const nowSec = nowD.getUTCSeconds();
  let delta = (targetMin * 60) - (nowMin * 60 + nowSec);
  if (delta <= 0) delta += 24 * 3600;
  return delta;
}

export function getToken() { return localStorage.getItem("mejecres_token") || ""; }
export function setToken(t) {
  if (t) localStorage.setItem("mejecres_token", t);
  else localStorage.removeItem("mejecres_token");
}

async function req(path, opts = {}) {
  const token = getToken();
  const res = await fetch(`${API_URL}${path}`, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {}),
    },
  });
  if (res.status === 401) { setToken(null); throw new Error("UNAUTHORIZED"); }
  if (res.status === 404) { const e = new Error("NOT_FOUND"); e.status = 404; throw e; }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export const api = {
  login: (username, password) =>
    req("/api/auth/login", { method: "POST", body: JSON.stringify({ username, password }) }),

  ringNow: () =>
    req("/api/hardware/ring", {
      method: "POST",
      body: JSON.stringify({ device_id: DEVICE_ID, duration: 5 }),
    }),

  getStatus: () => req(`/api/hardware/status?device_id=${DEVICE_ID}`),
  getRtcTime: () => req(`/api/hardware/time?device_id=${DEVICE_ID}`),

  listSchedules: () => req("/api/schedules"),
  createSchedule: (time_24, name, active = true) =>
    req("/api/schedules", {
      method: "POST",
      body: JSON.stringify({ time_24, name, active, device_id: DEVICE_ID }),
    }),
  updateSchedule: (id, time_24, name, active) =>
    req(`/api/schedules/${id}`, {
      method: "PUT",
      body: JSON.stringify({ time_24, name, active, device_id: DEVICE_ID }),
    }),
  deleteSchedule: (id) => req(`/api/schedules/${id}`, { method: "DELETE" }),
};