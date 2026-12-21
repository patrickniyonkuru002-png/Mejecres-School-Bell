# backend/app/routes/schedules.py
from datetime import datetime
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import BellSchedule
from app.security import require_admin, DEVICE_ID

router = APIRouter(prefix="/api/schedules", tags=["schedules"])


class ScheduleBody(BaseModel):
    time_24: str
    name: str
    active: bool = True
    device_id: str = DEVICE_ID


@router.get("")
def list_schedules(db: Session = Depends(get_db), _=Depends(require_admin)):
    rows = db.query(BellSchedule).order_by(BellSchedule.time_24.asc()).all()
    return [
        {"id": r.id, "device_id": r.device_id, "time": r.time_24, "name": r.name, "active": r.active}
        for r in rows
    ]


@router.post("")
def create_schedule(body: ScheduleBody, db: Session = Depends(get_db), _=Depends(require_admin)):
    row = BellSchedule(device_id=body.device_id, time_24=body.time_24, name=body.name, active=body.active)
    db.add(row); db.commit(); db.refresh(row)
    return {"id": row.id, "time": row.time_24, "name": row.name, "active": row.active}


@router.put("/{sid}")
def update_schedule(sid: int, body: ScheduleBody, db: Session = Depends(get_db), _=Depends(require_admin)):
    row = db.query(BellSchedule).filter_by(id=sid).first()
    if not row:
        raise HTTPException(404, "Schedule not found")
    row.time_24 = body.time_24
    row.name = body.name
    row.active = body.active
    db.commit(); db.refresh(row)
    return {"id": row.id, "time": row.time_24, "name": row.name, "active": row.active}


@router.delete("/{sid}")
def delete_schedule(sid: int, db: Session = Depends(get_db), _=Depends(require_admin)):
    row = db.query(BellSchedule).filter_by(id=sid).first()
    if not row:
        raise HTTPException(404, "Schedule not found")
    db.delete(row); db.commit()
    return {"deleted": sid}