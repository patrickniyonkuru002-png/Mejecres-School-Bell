# backend/app/models.py
from datetime import datetime
from sqlalchemy import Column, Integer, String, Boolean, DateTime
from app.database import Base


class BellSchedule(Base):
    __tablename__ = "bell_schedule"
    id = Column(Integer, primary_key=True, index=True)
    device_id = Column(String(64), index=True, nullable=False, default="mejecres-bell-01")
    time_24 = Column(String(5), nullable=False)
    name = Column(String(120), nullable=False)
    active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class BellCommand(Base):
    __tablename__ = "bell_command"
    id = Column(Integer, primary_key=True, index=True)
    device_id = Column(String(64), index=True, nullable=False, default="mejecres-bell-01")
    action = Column(String(16), nullable=False, default="RING")
    duration = Column(Integer, nullable=False, default=3)
    source = Column(String(16), nullable=False, default="manual")
    status = Column(String(16), nullable=False, default="pending")
    created_at = Column(DateTime, default=datetime.utcnow)
    delivered_at = Column(DateTime, nullable=True)
    completed_at = Column(DateTime, nullable=True)


class DeviceTime(Base):
    __tablename__ = "device_time"
    device_id = Column(String(64), primary_key=True)
    rtc_time = Column(String(40), nullable=False)
    rtc_timestamp = Column(Integer, nullable=True)
    rtc_source = Column(String(8), nullable=True)     # "rtc" | "ntp" | "none"
    received_at = Column(DateTime, default=datetime.utcnow)


class DeviceStatus(Base):
    __tablename__ = "device_status"
    device_id = Column(String(64), primary_key=True)
    last_seen = Column(DateTime, default=datetime.utcnow)
    ip = Column(String(64), nullable=True)
    rssi = Column(Integer, nullable=True)
    firmware = Column(String(40), nullable=True)
    rtc_detected = Column(Boolean, nullable=True)     # NEW