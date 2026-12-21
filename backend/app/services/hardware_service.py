# backend/app/services/hardware_service.py
import asyncio
from datetime import datetime
from typing import Optional, Dict
from sqlalchemy.orm import Session

from app.models import BellCommand, DeviceTime, DeviceStatus

_waiters: Dict[str, tuple] = {}


def _ensure_event(device_id: str, loop: asyncio.AbstractEventLoop) -> asyncio.Event:
    entry = _waiters.get(device_id)
    if entry is None or entry[1] is not loop:
        ev = asyncio.Event()
        _waiters[device_id] = (ev, loop)
        return ev
    return entry[0]


def _wake(device_id: str):
    entry = _waiters.get(device_id)
    if not entry:
        return
    ev, loop = entry
    try:
        loop.call_soon_threadsafe(ev.set)
    except Exception:
        pass


def request_ring(db: Session, device_id: str, duration: int = 3, source: str = "manual") -> BellCommand:
    cmd = BellCommand(device_id=device_id, action="RING", duration=duration,
                      source=source, status="pending")
    db.add(cmd); db.commit(); db.refresh(cmd)
    _wake(device_id)
    print(f"🔔 Ring queued for {device_id} (command #{cmd.id})")
    return cmd


def pop_pending_command(db: Session, device_id: str) -> Optional[BellCommand]:
    cmd = (
        db.query(BellCommand)
        .filter_by(device_id=device_id, status="pending")
        .order_by(BellCommand.id.asc())
        .first()
    )
    if not cmd:
        return None
    cmd.status = "delivered"
    cmd.delivered_at = datetime.utcnow()
    db.commit(); db.refresh(cmd)
    return cmd


def get_command(db: Session, command_id: int) -> Optional[BellCommand]:
    return db.query(BellCommand).filter_by(id=command_id).first()


def ack_command(db: Session, command_id: int, success: bool = True) -> bool:
    cmd = db.query(BellCommand).filter_by(id=command_id).first()
    if not cmd:
        return False
    cmd.status = "done" if success else "failed"
    cmd.completed_at = datetime.utcnow()
    db.commit()
    return True


async def wait_for_command(db: Session, device_id: str, timeout: float = 2.0) -> Optional[BellCommand]:
    cmd = pop_pending_command(db, device_id)
    if cmd:
        return cmd
    loop = asyncio.get_running_loop()
    ev = _ensure_event(device_id, loop)
    ev.clear()
    try:
        await asyncio.wait_for(ev.wait(), timeout=timeout)
    except asyncio.TimeoutError:
        pass
    return pop_pending_command(db, device_id)


def update_device_time(db: Session, device_id: str, rtc_time: Optional[str],
                       rtc_timestamp: Optional[int] = None,
                       rtc_source: Optional[str] = None):
    row = db.query(DeviceTime).filter_by(device_id=device_id).first()
    if not row:
        row = DeviceTime(device_id=device_id, rtc_time=rtc_time or "", rtc_timestamp=rtc_timestamp)
        db.add(row)
    if rtc_time is not None:
        row.rtc_time = rtc_time
        row.rtc_timestamp = rtc_timestamp
    row.rtc_source = rtc_source
    row.received_at = datetime.utcnow()
    db.commit()


def get_device_time(db: Session, device_id: str) -> Optional[dict]:
    row = db.query(DeviceTime).filter_by(device_id=device_id).first()
    if not row:
        return None
    return {
        "rtc_time": row.rtc_time,
        "rtc_timestamp": row.rtc_timestamp,
        "rtc_source": row.rtc_source,
        "received_at": row.received_at.isoformat(),
    }


def record_heartbeat(db: Session, device_id: str, ip: Optional[str], rssi: Optional[int],
                     firmware: Optional[str], rtc_detected: Optional[bool] = None):
    row = db.query(DeviceStatus).filter_by(device_id=device_id).first()
    if not row:
        row = DeviceStatus(device_id=device_id)
        db.add(row)
    row.last_seen = datetime.utcnow()
    row.ip = ip; row.rssi = rssi; row.firmware = firmware
    if rtc_detected is not None:
        row.rtc_detected = rtc_detected
    db.commit()


def get_device_status(db: Session, device_id: str) -> Optional[dict]:
    row = db.query(DeviceStatus).filter_by(device_id=device_id).first()
    if not row:
        return None
    age = (datetime.utcnow() - row.last_seen).total_seconds()
    return {
        "device_id": row.device_id,
        "online": age < 60,
        "last_seen": row.last_seen.isoformat(),
        "last_seen_age_seconds": int(age),
        "ip": row.ip, "rssi": row.rssi, "firmware": row.firmware,
        "rtc_detected": bool(row.rtc_detected),
    }