# backend/app/services/scheduler.py
"""
Runs every 15s. If a schedule row matches the current Kigali minute
and we haven't already fired it this minute, queue a 10-second RING.
Skips firing if the device is offline.
"""
from datetime import datetime, timezone, timedelta
from apscheduler.schedulers.background import BackgroundScheduler

from app.database import SessionLocal
from app.models import BellSchedule, BellCommand, DeviceStatus
from app.services import hardware_service

KIGALI = timezone(timedelta(hours=2))

SCHEDULED_RING_DURATION = 10  # seconds
DEVICE_ONLINE_WINDOW_SECONDS = 60

_last_fired_key: set[str] = set()


def _now_kigali() -> datetime:
    return datetime.now(timezone.utc).astimezone(KIGALI)


def _device_is_online(db, device_id: str) -> bool:
    row = db.query(DeviceStatus).filter_by(device_id=device_id).first()
    if not row or not row.last_seen:
        return False
    age = (datetime.utcnow() - row.last_seen).total_seconds()
    return age < DEVICE_ONLINE_WINDOW_SECONDS


def _tick():
    now_local = _now_kigali()
    hhmm = now_local.strftime("%H:%M")
    day_key = now_local.strftime("%Y-%m-%d")

    db = SessionLocal()
    try:
        rows = db.query(BellSchedule).filter_by(active=True).all()
        for row in rows:
            if row.time_24 != hhmm:
                continue

            key = f"{row.id}:{day_key}:{hhmm}"
            if key in _last_fired_key:
                continue
            _last_fired_key.add(key)

            # Dedupe: don't fire twice for the same slot
            day_start_utc = datetime.utcnow().replace(
                hour=0, minute=0, second=0, microsecond=0
            )
            already = (
                db.query(BellCommand)
                .filter(BellCommand.device_id == row.device_id)
                .filter(BellCommand.source == "schedule")
                .filter(BellCommand.status.in_(["pending", "delivered", "done"]))
                .filter(BellCommand.created_at >= day_start_utc)
                .all()
            )
            # any scheduled command for this exact minute already?
            slot_dedupe = any(
                (c.created_at + timedelta(hours=2)).strftime("%H:%M") == hhmm
                for c in already
            )
            if slot_dedupe:
                continue

            if not _device_is_online(db, row.device_id):
                print(f"⏭️  Skipping scheduled bell '{row.name}' @ {hhmm}: device offline")
                continue

            hardware_service.request_ring(
                db, row.device_id,
                duration=SCHEDULED_RING_DURATION,
                source="schedule",
            )
            print(f"⏰ Scheduled bell fired: '{row.name}' @ {hhmm} Kigali ({SCHEDULED_RING_DURATION}s)")

        if len(_last_fired_key) > 5000:
            _last_fired_key.clear()
    finally:
        db.close()


def start_scheduler() -> BackgroundScheduler:
    sched = BackgroundScheduler(timezone="UTC")
    sched.add_job(
        _tick, "interval", seconds=15,
        id="bell-schedule-tick",
        max_instances=1,
        coalesce=True,
    )
    sched.start()
    return sched