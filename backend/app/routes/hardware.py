# backend/app/routes/hardware.py
from datetime import datetime
from typing import Optional
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.security import require_admin, require_device, DEVICE_ID
from app.services import hardware_service

router = APIRouter(prefix="/api/hardware", tags=["hardware"])


class RingRequest(BaseModel):
    device_id: str = DEVICE_ID
    duration: int = 5


class HeartbeatPayload(BaseModel):
    device_id: str = DEVICE_ID
    ip: Optional[str] = None
    rssi: Optional[int] = None
    firmware: Optional[str] = None
    rtc_detected: Optional[bool] = None     # ← new: firmware tells us if the RTC module is present


class TimeSyncPayload(BaseModel):
    device_id: str = DEVICE_ID
    rtc_time: Optional[str] = None          # may be null if RTC missing
    rtc_timestamp: Optional[int] = None
    rtc_source: Optional[str] = None        # "rtc" | "ntp" | "none"  (new)


class AckPayload(BaseModel):
    command_id: int
    success: bool = True


@router.post("/ring")
def trigger_ring(payload: RingRequest, db: Session = Depends(get_db), _=Depends(require_admin)):
    cmd = hardware_service.request_ring(db, payload.device_id, duration=payload.duration, source="manual")
    return {"success": True, "command_id": cmd.id, "queued_at": cmd.created_at.isoformat()}


@router.get("/command/{command_id}")
def command_status(command_id: int, db: Session = Depends(get_db), _=Depends(require_admin)):
    cmd = hardware_service.get_command(db, command_id)
    if not cmd:
        raise HTTPException(404, "Command not found")
    return {
        "id": cmd.id, "status": cmd.status,
        "created_at": cmd.created_at.isoformat(),
        "delivered_at": cmd.delivered_at.isoformat() if cmd.delivered_at else None,
        "completed_at": cmd.completed_at.isoformat() if cmd.completed_at else None,
    }


@router.get("/status")
def status(device_id: str = DEVICE_ID, db: Session = Depends(get_db), _=Depends(require_admin)):
    st = hardware_service.get_device_status(db, device_id)
    if not st:
        return {"device_id": device_id, "online": False, "last_seen": None, "rtc_detected": False}
    return st


@router.get("/time")
def get_time(device_id: str = DEVICE_ID, db: Session = Depends(get_db), _=Depends(require_admin)):
    data = hardware_service.get_device_time(db, device_id)
    if not data:
        raise HTTPException(status_code=404, detail="Device has not synced yet")

    st = hardware_service.get_device_status(db, device_id)
    online = bool(st and st.get("online"))
    rtc_detected = bool(st and st.get("rtc_detected"))

    # Frontend shows the clock ONLY if device is online AND RTC module is detected
    return {
        "device_id": device_id,
        "rtc_time": data["rtc_time"],
        "rtc_timestamp": data["rtc_timestamp"],
        "received_at": data["received_at"],
        "rtc_source": data.get("rtc_source"),   # "rtc" | "ntp" | "none"
        "online": online,
        "rtc_detected": rtc_detected,
    }


@router.get("/poll")
async def poll(device_id: str = DEVICE_ID, db: Session = Depends(get_db), _=Depends(require_device)):
    cmd = await hardware_service.wait_for_command(db, device_id, timeout=2.0)
    if not cmd:
        return {"action": "NONE"}
    return {"action": cmd.action, "command_id": cmd.id, "duration": cmd.duration}


@router.post("/ack")
def ack(payload: AckPayload, db: Session = Depends(get_db), _=Depends(require_device)):
    ok = hardware_service.ack_command(db, payload.command_id, payload.success)
    return {"status": "ok" if ok else "not_found"}


@router.post("/heartbeat")
def heartbeat(payload: HeartbeatPayload, db: Session = Depends(get_db), _=Depends(require_device)):
    hardware_service.record_heartbeat(
        db, payload.device_id, payload.ip, payload.rssi, payload.firmware,
        rtc_detected=payload.rtc_detected,
    )
    return {"status": "ok", "received_at": datetime.utcnow().isoformat()}


@router.post("/time")
def sync_time(payload: TimeSyncPayload, db: Session = Depends(get_db), _=Depends(require_device)):
    hardware_service.update_device_time(
        db, payload.device_id, payload.rtc_time, payload.rtc_timestamp,
        rtc_source=payload.rtc_source,
    )
    return {"status": "ok"}