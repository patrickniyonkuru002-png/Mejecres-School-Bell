import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell, CalendarDays, Clock, History, Home, Plus, Pencil,
  Trash2, Volume2, VolumeX, Zap, LogOut, X, Check,
  ChevronRight, Menu, User, Lock, Eye, EyeOff,
} from "lucide-react";
import "./App.css";
import {
  api, setToken, getToken,
  parseKigaliWallClock, kigaliTimeStrFromMs, kigaliDateStrFromMs,
  secondsUntilKigaliHHMM,
} from "./api";

const to12Hour = (time24) => {
  const [hStr, mStr] = time24.split(":");
  let h = parseInt(hStr, 10);
  const period = h >= 12 ? "PM" : "AM";
  h = h % 12; if (h === 0) h = 12;
  return { hour12: String(h).padStart(2, "0"), minute: mStr, period };
};

const to24Hour = (hour12, minute, period) => {
  let h = parseInt(hour12, 10);
  if (period === "AM" && h === 12) h = 0;
  if (period === "PM" && h !== 12) h += 12;
  return `${String(h).padStart(2, "0")}:${minute}`;
};

function formatCountdown(totalSec) {
  if (totalSec <= 0) totalSec = 0;
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function App() {
  const [loggedIn, setLoggedIn] = useState(false);
  const [loginName, setLoginName] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [page, setPage] = useState("Dashboard");
  const [menuOpen, setMenuOpen] = useState(false);
  const [bells, setBells] = useState([]);
  const [history, setHistory] = useState([]);
  const [muted, setMuted] = useState(false);
  const [ringing, setRinging] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({
    hour12: "08", minute: "00", period: "AM", name: "", active: true,
  });
  const [notice, setNotice] = useState("");

  const [rtcAnchor, setRtcAnchor] = useState(null);
  const [displayMs, setDisplayMs] = useState(null);
  const [deviceOnline, setDeviceOnline] = useState(false);
  const lastAdjustRef = useRef(0);

  useEffect(() => {
    const t = getToken();
    if (!t) return;
    api.listSchedules()
      .then((list) => {
        setBells(list.map((r) => ({ id: r.id, time: r.time, name: r.name, active: r.active })));
        setLoggedIn(true);
      })
      .catch(() => setToken(null));
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      setDisplayMs((prev) => (prev === null ? null : prev + 1000));
    }, 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!loggedIn) return;
    let active = true;

    async function fetchRtc() {
      try {
        const data = await api.getRtcTime();
        if (!active) return;

        // RTC + online both required for the clock to show
        const rtcSource = data.rtc_source || "none";
        const rtcOk = data.online && rtcSource === "rtc";

        setDeviceOnline(data.online);

        if (!rtcOk) {
          setRtcAnchor(null);
          setDisplayMs(null);
          return;
        }

        const wallMs = parseKigaliWallClock(data.rtc_time);
        if (wallMs === null) {
          setRtcAnchor(null);
          setDisplayMs(null);
          return;
        }

        const receivedAt = Date.now();
        setRtcAnchor({ baseWallMs: wallMs, receivedAt });

        setDisplayMs((prev) => {
          if (prev === null) return wallMs;
          const expected = prev + (Date.now() - lastAdjustRef.current);
          const diff = Math.abs(wallMs - expected);
          if (diff > 5000) { lastAdjustRef.current = Date.now(); return wallMs; }
          lastAdjustRef.current = Date.now();
          return prev;
        });
      } catch (e) {
        if (String(e).includes("UNAUTHORIZED")) { logout(); return; }
        setDeviceOnline(false);
        setRtcAnchor(null);
        setDisplayMs(null);
      }
    }

    fetchRtc();
    const id = setInterval(fetchRtc, 1000);
    return () => { active = false; clearInterval(id); };
  }, [loggedIn]);

  const rtcKigaliNowMs = displayMs;
  const showRtcClock = deviceOnline && rtcKigaliNowMs !== null;

  const sortedBells = useMemo(
    () => [...bells].sort((a, b) => a.time.localeCompare(b.time)),
    [bells]
  );
  const activeBells = sortedBells.filter((b) => b.active);

  const nextBell = useMemo(() => {
    if (!activeBells.length || rtcKigaliNowMs === null) return null;
    let best = null, bestSec = Infinity;
    for (const b of activeBells) {
      const s = secondsUntilKigaliHHMM(b.time, rtcKigaliNowMs);
      if (s < bestSec) { bestSec = s; best = b; }
    }
    return best;
  }, [activeBells, rtcKigaliNowMs]);

  const nextBellSeconds = useMemo(
    () => (nextBell && rtcKigaliNowMs !== null)
      ? secondsUntilKigaliHHMM(nextBell.time, rtcKigaliNowMs)
      : null,
    [nextBell, rtcKigaliNowMs]
  );

  async function signIn(event) {
    event.preventDefault();
    try {
      const { token } = await api.login(loginName.trim(), loginPassword);
      setToken(token);
      setLoggedIn(true);
      setLoginError("");
      const list = await api.listSchedules();
      setBells(list.map((r) => ({ id: r.id, time: r.time, name: r.name, active: r.active })));
    } catch (e) {
      setLoginError("Incorrect username or password.");
    }
  }

  function logout() {
    setToken(null);
    setLoggedIn(false);
    setLoginPassword("");
    setPage("Dashboard");
    setRtcAnchor(null);
    setDisplayMs(null);
    setDeviceOnline(false);
    setBells([]);
  }

  function openAddModal() {
    setEditingId(null);
    setForm({ hour12: "08", minute: "00", period: "AM", name: "", active: true });
    setModalOpen(true);
  }
  function openEditModal(bell) {
    const p = to12Hour(bell.time);
    setEditingId(bell.id);
    setForm({ hour12: p.hour12, minute: p.minute, period: p.period, name: bell.name, active: bell.active });
    setModalOpen(true);
  }

  async function saveBell(event) {
    event.preventDefault();
    const name = form.name.trim();
    if (!name) return;
    const time24 = to24Hour(form.hour12, form.minute, form.period);
    try {
      if (editingId !== null) {
        const r = await api.updateSchedule(editingId, time24, name, form.active);
        setBells((old) => old.map((b) =>
          b.id === editingId ? { id: r.id, time: r.time, name: r.name, active: r.active } : b));
        setNotice("Bell updated successfully.");
      } else {
        const r = await api.createSchedule(time24, name, form.active);
        setBells((old) => [...old, { id: r.id, time: r.time, name: r.name, active: r.active }]);
        setNotice("New bell added.");
      }
      setModalOpen(false);
    } catch (e) {
      if (String(e).includes("UNAUTHORIZED")) logout();
      else setNotice("❌ Could not save bell.");
    }
  }

  async function deleteBell(id) {
    const bell = bells.find((b) => b.id === id);
    if (!bell) return;
    if (!window.confirm(`Delete "${bell.name}" from the schedule?`)) return;
    try {
      await api.deleteSchedule(id);
      setBells((old) => old.filter((b) => b.id !== id));
      setNotice("Bell deleted.");
    } catch (e) {
      if (String(e).includes("UNAUTHORIZED")) logout();
      else setNotice("❌ Could not delete bell.");
    }
  }

  async function toggleBell(id) {
    const b = bells.find((x) => x.id === id);
    if (!b) return;
    try {
      const r = await api.updateSchedule(id, b.time, b.name, !b.active);
      setBells((old) => old.map((x) => x.id === id ? { ...x, active: r.active } : x));
    } catch (e) {
      if (String(e).includes("UNAUTHORIZED")) logout();
      else setNotice("❌ Could not toggle bell.");
    }
  }

  async function ringNow() {
    if (muted) { setNotice("Unmute the bell before ringing."); return; }
    if (!deviceOnline) { setNotice("❌ Device offline — cannot ring."); return; }
    try {
      await api.ringNow();
      const record = { id: Date.now(), name: "Manual Ring", time: new Date().toLocaleString("en-GB") };
      setHistory((old) => [record, ...old].slice(0, 100));
      setRinging(true);
      setNotice("Ring command sent — bell will ring for 5 seconds.");
      window.setTimeout(() => setRinging(false), 5500);
    } catch (e) {
      if (String(e).includes("UNAUTHORIZED")) { logout(); return; }
      setNotice("❌ Failed to reach bell. Check backend connection.");
    }
  }

  function clearHistory() {
    if (!history.length) return;
    if (!window.confirm("Clear all ring history?")) return;
    setHistory([]);
    setNotice("Ring history cleared.");
  }

  function navigate(dest) {
    setPage(dest);
    setMenuOpen(false);
    setNotice("");
  }

  const navItems = [
    { label: "Dashboard", icon: Home },
    { label: "Bell Schedule", icon: CalendarDays },
    { label: "Ring History", icon: History },
  ];

  if (!loggedIn) {
    return (
      <div className="login-page">
        <div className="login-visual">
          <div className="login-visual-top">
            <div className="login-visual-logo"><Bell size={24} /></div>
            <div className="login-visual-brand-text">
              <strong>MEJECRES</strong><span>School Bell System</span>
            </div>
          </div>
          <div className="login-visual-body">
            <h2>Every bell,<br /><span>perfectly on time.</span></h2>
            <p>A modern, reliable school bell management platform.</p>
          </div>
          <div className="login-orb" aria-hidden="true">
            <Bell size={140} strokeWidth={0.8} />
          </div>
        </div>
        <div className="login-form-panel">
          <form className="login-card" onSubmit={signIn}>
            <div className="login-mobile-brand">
              <div className="login-mobile-mark"><Bell size={22} /></div>
              <div><strong>MEJECRES</strong><span>School Bell System</span></div>
            </div>
            <div className="login-heading"><h1>Welcome to School bell</h1></div>
            <div className="login-field">
              <label htmlFor="username">Username</label>
              <div className="login-input-wrap">
                <User size={17} />
                <input id="username" value={loginName}
                  onChange={(e) => setLoginName(e.target.value)}
                  placeholder="Enter your username" autoComplete="username" required />
              </div>
            </div>
            <div className="login-field">
              <label htmlFor="password">Password</label>
              <div className="login-input-wrap">
                <Lock size={17} />
                <input id="password" type={showPassword ? "text" : "password"}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="Enter your password" autoComplete="current-password" required />
                <button type="button" className="login-eye"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}>
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            {loginError && (<p className="error-message"><X size={15} /> {loginError}</p>)}
            <button className="login-submit" type="submit">Enter <ChevronRight size={18} /></button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark"><Bell size={23} /></div>
          <div className="brand-text"><strong>MEJECRES</strong><span>School Bell System</span></div>
          <button className="mobile-close" onClick={() => setMenuOpen(false)}><X size={20} /></button>
        </div>
        <nav>
          {navItems.map(({ label, icon: Icon }) => (
            <button key={label}
              className={`nav-link ${page === label ? "nav-active" : ""}`}
              onClick={() => navigate(label)}>
              <Icon size={19} /><span>{label}</span>
              {page === label && <span className="nav-indicator" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button className="logout-button" onClick={logout}><LogOut size={18} /> Sign out</button>
        </div>
      </aside>

      {menuOpen && (
        <button className="mobile-backdrop" onClick={() => setMenuOpen(false)} aria-label="Close menu" />
      )}

      <main className="main">
        <header className="topbar">
          <button className="menu-button" onClick={() => setMenuOpen(true)} aria-label="Open menu">
            <Menu size={21} />
          </button>
          <div>
            <h1>{page}</h1>
            <p className="topbar-subtitle">
              {page === "Dashboard" && "Your school bell at a glance."}
              {page === "Bell Schedule" && "Create and manage your bell timetable."}
              {page === "Ring History" && "Review recent manual ring activity."}
            </p>
          </div>

          <div className="topbar-clock">
            <div className="clock-icon"><Clock size={20} /></div>
            <div>
              <strong>{showRtcClock ? kigaliTimeStrFromMs(rtcKigaliNowMs) : "--:--:--"}</strong>
              <span>{showRtcClock ? kigaliDateStrFromMs(rtcKigaliNowMs) : "Waiting for RTC device…"}</span>
            </div>
          </div>
        </header>

        {notice && (
          <div className="notice" role="status">
            <Check size={17} /> {notice}
            <button onClick={() => setNotice("")} aria-label="Dismiss message"><X size={16} /></button>
          </div>
        )}

        {page === "Dashboard" && (
          <>
            <section className="welcome-banner">
              <div>
                <span className="banner-tag">Daily overview</span>
                <h2>Good day, Administrator</h2>
                <p>Keep your school day running on time.</p>
              </div>
              <div className="banner-art"><Bell size={58} /></div>
            </section>

            <section className="stats">
              <Stat icon={<CalendarDays />} label="Scheduled bells" value={bells.length} />
              <Stat icon={<Check />} label="Active bells" value={activeBells.length} />
              <Stat icon={<Clock />} label="Next bell"
                value={nextBell?.time || "--:--"}
                note={nextBell?.name || (deviceOnline ? "No active bells" : "Device offline")} />
              <Stat icon={<History />} label="Manual rings today"
                value={history.filter((i) =>
                  new Date(i.id).toDateString() === new Date().toDateString()).length} />
            </section>

            <section className="dashboard-grid">
              <div className="content-card schedule-card">
                <div className="section-heading">
                  <div>
                    <h2>Today's schedule</h2>
                    <p>Your upcoming school bell events · Kigali time</p>
                  </div>
                  <button className="btn btn-outline" onClick={() => navigate("Bell Schedule")}>
                    View schedule <ChevronRight size={16} />
                  </button>
                </div>

                <div className="next-bell">
                  <div className="next-icon"><Clock size={21} /></div>
                  <div>
                    <span>NEXT BELL</span>
                    <strong>{nextBell?.name || (deviceOnline ? "No upcoming bell" : "Waiting for device…")}</strong>
                  </div>
                  <div className="next-time">
                    <strong>{nextBell?.time || "--:--"}</strong>
                    <span>{nextBellSeconds !== null ? formatCountdown(nextBellSeconds) : "--:--:--"}</span>
                  </div>
                </div>

                <div className="compact-list">
                  {sortedBells.filter((b) => b.active).slice(0, 5).map((b) => (
                    <div className="compact-row" key={b.id}>
                      <span className="compact-time">{b.time}</span>
                      <span className="timeline-dot" />
                      <span className="compact-name">{b.name}</span>
                      <span className="active-pill">Active</span>
                    </div>
                  ))}
                  {!activeBells.length && <p className="empty-state">No active bells scheduled.</p>}
                </div>
              </div>

              <div className="content-card control-card">
                <div className="section-heading">
                  <div>
                    <h2>Bell control</h2>
                    <p>Manual sound controls · rings for 5s</p>
                  </div>
                  <span className={`connection-badge ${ringing ? "ringing-badge" : ""}`}>
                    <i /> {ringing ? "Ringing" : (deviceOnline ? "Device online" : "Device offline")}
                  </span>
                </div>
                <button
                  className={`ring-button ${ringing ? "ringing" : ""}`}
                  onClick={ringNow}
                  disabled={muted || ringing || !deviceOnline}
                >
                  <Zap size={20} /> {ringing ? "Ringing…" : "Ring now"}
                </button>
                <button
                  className="mute-button"
                  onClick={() => {
                    setMuted((v) => !v);
                    setNotice(muted ? "Bell unmuted in dashboard." : "Bell muted in dashboard.");
                  }}
                >
                  <span className="mute-icon">
                    {muted ? <VolumeX size={20} /> : <Volume2 size={20} />}
                  </span>
                  <span>
                    <strong>{muted ? "Unmute bell" : "Mute bell"}</strong>
                    <small>{muted ? "Bell controls are muted" : "Temporarily disable ringing"}</small>
                  </span>
                  <span className={`switch ${muted ? "switch-on" : ""}`}><i /></span>
                </button>
              </div>
            </section>
          </>
        )}

        {page === "Bell Schedule" && (
          <section className="content-card full-card">
            <div className="section-heading">
              <div>
                <h2>Bell timetable</h2>
                <p>{activeBells.length} active of {bells.length} scheduled events · All times Kigali (UTC+2)</p>
              </div>
              <button className="btn btn-primary" onClick={openAddModal}>
                <Plus size={18} /> Add bell
              </button>
            </div>
            <div className="table-scroll">
              <table className="bell-table">
                <thead>
                  <tr>
                    <th>Time (Kigali)</th><th>Event name</th><th>Status</th>
                    <th className="actions-head">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedBells.map((bell) => (
                    <tr key={bell.id}>
                      <td><span className="table-time"><Clock size={15} />{bell.time}</span></td>
                      <td className="table-event">{bell.name}</td>
                      <td>
                        <button
                          className={`status-toggle ${bell.active ? "status-on" : ""}`}
                          onClick={() => toggleBell(bell.id)}
                        >
                          <i />{bell.active ? "Active" : "Inactive"}
                        </button>
                      </td>
                      <td>
                        <div className="table-actions">
                          <button className="action-btn edit-action" onClick={() => openEditModal(bell)} title="Edit bell">
                            <Pencil size={16} />
                          </button>
                          <button className="action-btn delete-action" onClick={() => deleteBell(bell.id)} title="Delete bell">
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!sortedBells.length && (
                    <tr><td colSpan="4" className="empty-state">No bells yet. Add your first bell.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {page === "Ring History" && (
          <section className="content-card full-card">
            <div className="section-heading">
              <div>
                <h2>Ring history</h2>
                <p>{history.length} recent manual ring records</p>
              </div>
              <button className="btn btn-outline" onClick={clearHistory} disabled={!history.length}>
                <Trash2 size={16} /> Clear history
              </button>
            </div>
            {history.length ? (
              <div className="history-list">
                {history.map((item) => (
                  <div className="history-row" key={item.id}>
                    <div className="history-icon"><Bell size={19} /></div>
                    <div><strong>{item.name}</strong><span>Manual control</span></div>
                    <time>{item.time}</time>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty-history">
                <History size={35} />
                <strong>No ring history yet</strong>
                <span>Manual ring activity will appear here.</span>
              </div>
            )}
          </section>
        )}
      </main>

      {modalOpen && (
        <div className="modal-backdrop" onMouseDown={(e) => {
          if (e.target === e.currentTarget) setModalOpen(false);
        }}>
          <form className="bell-modal" onSubmit={saveBell}>
            <div className="modal-heading">
              <div>
                <span className="eyebrow">{editingId !== null ? "UPDATE EVENT" : "NEW EVENT"}</span>
                <h2>{editingId !== null ? "Edit bell" : "Add a bell"}</h2>
              </div>
              <button type="button" className="modal-close" onClick={() => setModalOpen(false)} aria-label="Close">
                <X size={20} />
              </button>
            </div>
            <div className="modal-field">
              <label htmlFor="bell-hour">Bell time (Kigali)</label>
              <div className="time-picker">
                <select id="bell-hour" value={form.hour12}
                  onChange={(e) => setForm({ ...form, hour12: e.target.value })} aria-label="Hour">
                  {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"))
                    .map((h) => <option key={h} value={h}>{h}</option>)}
                </select>
                <span className="time-sep">:</span>
                <select id="bell-minute" value={form.minute}
                  onChange={(e) => setForm({ ...form, minute: e.target.value })} aria-label="Minute">
                  {Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0"))
                    .map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
                <select id="bell-period" value={form.period}
                  onChange={(e) => setForm({ ...form, period: e.target.value })} aria-label="Period">
                  <option value="AM">AM</option><option value="PM">PM</option>
                </select>
              </div>
            </div>
            <div className="modal-field">
              <label htmlFor="bell-name">Event name</label>
              <input id="bell-name" required maxLength={70} value={form.name}
                placeholder="e.g. Morning Assembly"
                onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <label className="modal-check">
              <input type="checkbox" checked={form.active}
                onChange={(e) => setForm({ ...form, active: e.target.checked })} />
              Enable this bell
            </label>
            <div className="modal-actions">
              <button type="button" className="btn btn-outline" onClick={() => setModalOpen(false)}>Cancel</button>
              <button type="submit" className="btn btn-primary"><Check size={17} /> Save bell</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

function Stat({ icon, label, value, note }) {
  return (
    <article className="stat-card">
      <div className="stat-icon">{icon}</div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
        {note && <small>{note}</small>}
      </div>
    </article>
  );
}

export default App;