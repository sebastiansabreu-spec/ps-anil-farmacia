import os
import json
import calendar
from datetime import date, datetime
from typing import Optional
from io import BytesIO

from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, Form, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import create_engine, Column, String, Integer, Boolean, Date, Text, ForeignKey, DateTime, UniqueConstraint
from sqlalchemy.orm import declarative_base, sessionmaker, Session, relationship
from sqlalchemy.pool import NullPool
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment
from dotenv import load_dotenv

load_dotenv()

DEFAULT_SQLITE_URL = "sqlite:////tmp/pharmashift_cloud.db" if os.getenv("VERCEL") else "sqlite:///./pharmashift_local.db"
RAW_DATABASE_URL = (
    os.getenv("DATABASE_URL")
    or os.getenv("POSTGRES_URL")
    or os.getenv("DATABASE_URL_UNPOOLED")
    or os.getenv("POSTGRES_URL_NON_POOLING")
    or DEFAULT_SQLITE_URL
)
DATABASE_URL = RAW_DATABASE_URL.strip()
if DATABASE_URL.startswith("postgres://"):
    DATABASE_URL = DATABASE_URL.replace("postgres://", "postgresql://", 1)

IS_PERSISTENT_DB = DATABASE_URL.startswith("postgresql")

if DATABASE_URL.startswith("sqlite"):
    engine = create_engine(
        DATABASE_URL,
        connect_args={"check_same_thread": False},
        pool_pre_ping=True,
    )
elif os.getenv("VERCEL"):
    engine = create_engine(
        DATABASE_URL,
        poolclass=NullPool,
        pool_pre_ping=True,
    )
else:
    engine = create_engine(
        DATABASE_URL,
        pool_pre_ping=True,
        pool_recycle=300,
    )
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()

# =====================================================================
# MODELOS DO BANCO DE DADOS (Neon PostgreSQL / SQLite Local)
# =====================================================================
class Sector(Base):
    __tablename__ = "sectors"
    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(30), unique=True, nullable=False)
    name = Column(String(120), nullable=False)

class Medication(Base):
    __tablename__ = "medications"
    id = Column(Integer, primary_key=True, index=True)
    code = Column(String(30), unique=True, nullable=False)
    name = Column(String(200), unique=True, nullable=False, index=True)
    presentation = Column(String(80), default="PADRONIZADO")
    is_high_alert = Column(Boolean, default=False)
    min_stock_alert = Column(Integer, default=20)
    active = Column(Boolean, default=True)

class DailyShiftLog(Base):
    __tablename__ = "daily_shift_logs"
    id = Column(Integer, primary_key=True, index=True)
    sector_id = Column(Integer, ForeignKey("sectors.id"), nullable=False)
    medication_id = Column(Integer, ForeignKey("medications.id"), nullable=False, index=True)
    log_date = Column(Date, nullable=False, index=True)

    sd_initial_balance = Column(Integer, default=0)
    sd_dispensed = Column(Integer, default=0)
    sd_leftover = Column(Integer, nullable=True)

    sn_dispensed = Column(Integer, default=0)
    sn_leftover = Column(Integer, nullable=True)

    excel_formula_used = Column(Integer, default=0)
    real_total_used = Column(Integer, default=0)
    has_discrepancy = Column(Boolean, default=False)
    discrepancy_reason = Column(String(255), nullable=True)
    notes = Column(Text, nullable=True)
    updated_by = Column(String(100), default="Farmácia")
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    medication = relationship("Medication")
    __table_args__ = (UniqueConstraint("sector_id", "medication_id", "log_date", name="uq_sector_med_date"),)

class UserAccess(Base):
    __tablename__ = "user_accesses"
    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    username = Column(String(60), unique=True, nullable=False, index=True)
    role = Column(String(50), default="Farmacêutico(a)") # Admin, Farmacêutico(a), Técnico(a), Auditor(a)
    crf_or_registration = Column(String(40), nullable=True)
    pin_code = Column(String(60), nullable=False, default="1234")
    shift_default = Column(String(20), default="AMBOS") # SD, SN, AMBOS
    active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)

Base.metadata.create_all(bind=engine)

# =====================================================================
# CLASSIFICAÇÃO E MOTOR DE CÁLCULO (EXCEL LEGADO vs SAAS AUDITADO)
# =====================================================================
DEFAULT_MEDICATIONS = [
    "ACETILCISTEÍNA 100MG/ML AMP", "ACETILCISTEÍNA 20MG/ML XAROPE", "ACETILCISTEÍNA 40MG/ML XAROPE",
    "ACIDO ACETILSALICÍLICO 100MG", "ACIDO ASCÓRBICO 100MG/ML", "ACIDO TRANEXÂMICO", "ADENOSINA 3MG/ML",
    "ADRENALINA 1MG/ML", "ATROPINA 0,25MG/ML", "ÁGUA PARA INJEÇÃO 10ML", "ÁGUA PARA INJEÇÃO 250ML",
    "ÁGUA PARA INJEÇÃO 500ML", "AMIODARONA 50MG/ML", "AMINOFILINA 24MG/ML", "ANLODIPINO 5MG",
    "ANLODIPINO 10MG", "ATENOLOL 50MG", "AZITROMICINA 500MG", "BROMOPRIDA 10MG/ML", "BUSCOPAM COMPOSTO",
    "BUSCOPAN SIMPLES", "CAPTOPRIL 25MG", "CEFTRIAXONA 1G EV/IM", "CETOPROFENO 100MG EV", "CETOPROFENO IM",
    "CLOPIDOGREL 75MG", "CLORETO DE POTÁSSIO 10%", "CLORETO DE SÓDIO 10% 10ML", "CLORETO DE SÓDIO 0,9% 100ML",
    "CLORETO DE SÓDIO 0,9% 250ML", "CLORETO DE SÓDIO 0,9% 500ML", "COMPLEXO B", "DEXAMETASONA 4MG/ML",
    "DEXCLORFENIRAMINA (XAROPE)", "DEXCLORFENIRAMINA 2MG/ COMP", "DICLOFENACO 75MG/3ML", "DIPIRONA 500MG/ML",
    "DIPIRONA 500MG COMPRIMIDO", "DIPIRONA 500MG/20ML", "DOBUTAMINA", "DOMPERIDONA", "DRAMIN B6 EV",
    "ENOXAPARINA", "ETILEFRINA 10MG/ML", "FITOMENADIONA 10MG/ML", "FLORAX ADULTO", "FLORAX PEDIATRICO",
    "FUROSEMIDA 40MG COMPRIMIDO", "FUROSEMIDA 10MG/ML", "GLICOSE 25% 10ML", "GLICOSE 50% 10ML",
    "GLICOSE 5% 100ML", "GLICOSE 5% 250ML", "GLICOSE 5% 500ML", "GLICONATO DE CÁLCIO 10%",
    "HIDRALAZINA 25MG COMPRIMIDO", "HIDRALAZINA 20MG/ML", "HIDROCORTISONA 100MG", "HIDROCORTISONA 500MG",
    "HIDROCLOROTIA- ZIDA 25MG", "HIDRÓXIDO DE ALUMÍNIO", "IBUPROFENO 600MG", "IBUPROFENO GOTAS",
    "IPRATRÓPIO (ATROVENT)", "ISOSSORBIDA 5MG SUBLINGUAL", "LACTULOSE 100ML", "LIDOCAÍNA SEM VASO",
    "LIDOCAÍNA GELÉIA", "LORATADINA 10MG", "LORATADINA XAROPE", "LOSARTANA 50MG", "METILPREDNISOLONA 125MG",
    "METILPREDNISOLONA 500MG", "METOCLOPRAMIDA 10MG/ML", "METRONIDAZOL 5MG/ML 100ML", "METROPOLOL 5MG/ML",
    "METROPOLOL 25MG", "NIFEDIPINO 10MG", "NIFEDIPINO 20MG", "NITROPRUSSETO DE SÓDIO",
    "NORADRENALINA (NOREPINEFRINA)", "NITROGLICERINA", "OMEPRAZOL 20MG (CAPS)", "OMEPRAZOL 40MG/10ML",
    "ONDANSETRONA 2MG/4ML", "ONDANSETRONA 8MG COMP", "OLEO MINERAL", "PARACETAMOL 200MG/ML",
    "PARACETAMOL 500MG", "PENICILINA 600.000UI", "PENICILINA 1200.000 UI", "PREDNISONA 20MG",
    "PROMETAZINA (FENERGAN) 25MG/ML", "PROMETAZINA (FENERGAN) COMP.", "PROPRANOLOL 40MG",
    "RINGER LACTATO 500ML", "RINGER SIMPLES 500ML", "SAIS DE REIDRATAÇÃO", "SALBUTAMOL XAROPE",
    "SIMETICONA GOTAS", "SINVASTATINA 20MG", "SORO GLICOFISIOLOGICO", "SUCCINILCOLINA (SUXAMETÔNIO 100MG)",
    "SULFATO DE MAGNÉSIO 50%", "SULFADIAZINA DE PRATA 1%", "SULFAMETOXAZOL+TRIMETOPRIMA",
    "SALBUTAMOL AEROSOL", "TENOXICAM 20MG", "INSULINA REGULAR", "CARVAO ATIVADO", "BICARBONATO DE SODIO",
    "DEXAMETASONA CREME", "NEOMICINA", "DOMPERIDONA 1MG/ML"
]

def categorize_medication(clean_name: str) -> tuple:
    upper = clean_name.upper()
    if any(k in upper for k in ["AMP", "ML", "INJ", "FRASCO", "XAROPE", "GOTAS"]):
        pres = "INJETÁVEL / LÍQUIDO"
    elif any(k in upper for k in ["COMP", "CAPS", "MG"]):
        pres = "SÓLIDO ORAL"
    else:
        pres = "PADRONIZADO"

    is_mav = any(k in upper for k in [
        "ADRENALINA", "CLORETO DE POTÁSSIO", "INSULINA", "HEPARINA",
        "MORFINA", "FENTANIL", "MIDAZOLAM", "TRAMADOL", "DIAZEPAM",
        "FENITOÍNA", "HALOPERIDOL", "NORADRENALINA"
    ])
    return pres, is_mav

def compute_shift_metrics(
    sd_initial: int,
    sd_dispensed: int,
    sd_leftover: Optional[int],
    sn_dispensed: int,
    sn_leftover: Optional[int]
) -> dict:
    d4 = sd_dispensed or 0
    d5 = sd_leftover
    d6 = sn_dispensed or 0
    d7 = sn_leftover

    d5_v = d5 if d5 is not None else 0
    d7_v = d7 if d7 is not None else 0

    if d5_v == d7_v and (d4 + d6) == 0:
        excel_raw = 0
    elif (d5 is None or d5_v == 0) and (d7 is None or d7_v == 0):
        excel_raw = d4 + d6
    elif d5_v > d4:
        excel_raw = d5_v + d6 - d7_v
    else:
        excel_raw = d4 + d6 - d7_v

    reasons = []
    sd_available = (sd_initial or 0) + d4
    if d5 is not None:
        sd_used = sd_available - d5
        if sd_used < 0:
            reasons.append(f"Sobra SD ({d5}) > Disponível SD ({sd_available})")
    else:
        sd_used = d4

    sn_initial = d5 if d5 is not None else sd_available
    sn_available = sn_initial + d6
    if d7 is not None:
        sn_used = sn_available - d7
        if sn_used < 0:
            reasons.append(f"Sobra SN ({d7}) > Disponível SN ({sn_available})")
    else:
        sn_used = d6

    if d5 is not None and d5 > 0 and d7 is None and d6 == 0:
        reasons.append(f"Sobra SD ({d5}) registrada sem fechamento de Sobra SN")

    if excel_raw < 0:
        reasons.append(f"Fórmula Excel gerou negativo ({excel_raw})")

    real_used = max(0, sd_used) + max(0, sn_used)
    return {
        "excel_formula_used": excel_raw,
        "real_total_used": real_used,
        "has_discrepancy": len(reasons) > 0,
        "discrepancy_reason": " | ".join(reasons) if reasons else None
    }

def seed_initial_database():
    db = SessionLocal()
    try:
        sector = db.query(Sector).filter_by(code="FARM-CENTRAL").first()
        if not sector:
            sector = Sector(code="FARM-CENTRAL", name="Farmácia Satélite / Pronto Socorro")
            db.add(sector)
            db.commit()
            db.refresh(sector)

        if db.query(Medication).count() == 0:
            for idx, med_name in enumerate(DEFAULT_MEDICATIONS, start=1):
                pres, is_mav = categorize_medication(med_name)
                db.add(Medication(
                    code=f"MED-{idx:03d}",
                    name=med_name,
                    presentation=pres,
                    is_high_alert=is_mav
                ))
            db.commit()

        if db.query(UserAccess).count() == 0:
            default_users = [
                UserAccess(name="Acesso Central (Plantão)", username="central", role="Central", crf_or_registration="PS-ANIL", pin_code="1234", shift_default="AMBOS"),
                UserAccess(name="Coordenação de Farmácia", username="admin", role="Admin", crf_or_registration="CRF-MA", pin_code="1234", shift_default="AMBOS"),
                UserAccess(name="Plantonista Diurno A (Farmacêutico)", username="plantao.sda", role="Farmacêutico(a)", crf_or_registration="CRF-MA", pin_code="1234", shift_default="SD"),
                UserAccess(name="Plantonista Diurno B (Farmacêutico)", username="plantao.sdb", role="Farmacêutico(a)", crf_or_registration="CRF-MA", pin_code="1234", shift_default="SD"),
                UserAccess(name="Plantonista Noturno A (Farmacêutico)", username="plantao.sna", role="Farmacêutico(a)", crf_or_registration="CRF-MA", pin_code="1234", shift_default="SN"),
                UserAccess(name="Plantonista Noturno B (Farmacêutico)", username="plantao.snb", role="Farmacêutico(a)", crf_or_registration="CRF-MA", pin_code="1234", shift_default="SN"),
                UserAccess(name="Técnico(a) de Farmácia (Diurno)", username="tecnico.sd", role="Técnico(a) de Farmácia", crf_or_registration="COREN/TEC", pin_code="1234", shift_default="SD"),
                UserAccess(name="Técnico(a) de Farmácia (Noturno)", username="tecnico.sn", role="Técnico(a) de Farmácia", crf_or_registration="COREN/TEC", pin_code="1234", shift_default="SN"),
            ]
            for u in default_users:
                db.add(u)
            db.commit()
        elif not db.query(UserAccess).filter_by(username="central").first():
            db.add(
                UserAccess(name="Acesso Central (Plantão)", username="central", role="Central", crf_or_registration="PS-ANIL", pin_code="1234", shift_default="AMBOS")
            )
            db.commit()
    finally:
        db.close()

seed_initial_database()

# =====================================================================
# ENDPOINTS FASTAPI
# =====================================================================
app = FastAPI(title="Farmácia Hospitalar API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

class ShiftUpsertPayload(BaseModel):
    medication_id: Optional[int] = None
    medication_name: Optional[str] = None
    log_date: date
    sd_initial_balance: int = 0
    sd_dispensed: int = 0
    sd_leftover: Optional[int] = None
    sn_dispensed: int = 0
    sn_leftover: Optional[int] = None
    notes: Optional[str] = None
    updated_by: str = "Farmacêutico(a)"

class MedicationCreatePayload(BaseModel):
    name: str
    code: Optional[str] = None
    presentation: str = "PADRONIZADO"
    is_high_alert: bool = False
    min_stock_alert: int = 20

class MedicationUpdatePayload(BaseModel):
    name: Optional[str] = None
    presentation: Optional[str] = None
    is_high_alert: Optional[bool] = None
    min_stock_alert: Optional[int] = None
    active: Optional[bool] = None

class UserCreatePayload(BaseModel):
    name: str
    username: str
    role: str = "Farmacêutico(a)"
    crf_or_registration: Optional[str] = None
    pin_code: str = "1234"
    shift_default: str = "AMBOS"

class UserUpdatePayload(BaseModel):
    name: Optional[str] = None
    role: Optional[str] = None
    crf_or_registration: Optional[str] = None
    pin_code: Optional[str] = None
    shift_default: Optional[str] = None
    active: Optional[bool] = None

class SectorUpdatePayload(BaseModel):
    name: str
    code: Optional[str] = None

class SyncLogItem(BaseModel):
    medication_name: str
    log_date: date
    sd_initial_balance: int = 0
    sd_dispensed: int = 0
    sd_leftover: Optional[int] = None
    sn_dispensed: int = 0
    sn_leftover: Optional[int] = None
    notes: Optional[str] = None
    updated_by: str = "Sincronização"

class SyncMedicationItem(BaseModel):
    code: Optional[str] = None
    name: str
    presentation: str = "PADRONIZADO"
    is_high_alert: bool = False
    min_stock_alert: int = 20
    active: bool = True

class LoginPayload(BaseModel):
    username: str
    password: str

class SyncUserItem(BaseModel):
    name: str
    username: str
    role: str = "Farmacêutico(a)"
    crf_or_registration: Optional[str] = None
    pin_code: str = "1234"
    shift_default: str = "AMBOS"
    active: bool = True

class SyncStatePayload(BaseModel):
    medications: list[SyncMedicationItem] = []
    logs: list[SyncLogItem] = []
    users: list[SyncUserItem] = []
    deleted_usernames: list[str] = []
    deleted_medications: list[str] = []
    merge_mode: str = "safe"  # "safe" (preserva existentes) | "overwrite" (sobrescreve conflitos)
    apply_deletions: bool = False

class PasswordChangePayload(BaseModel):
    username: str
    new_password: str
    name: Optional[str] = None
    role: Optional[str] = None

MONTH_NAMES_PT = {
    "JANEIRO": 1, "FEVEREIRO": 2, "MARÇO": 3, "MARCO": 3, "ABRIL": 4,
    "MAIO": 5, "JUNHO": 6, "JULHO": 7, "AGOSTO": 8, "SETEMBRO": 9,
    "OUTUBRO": 10, "NOVEMBRO": 11, "DEZEMBRO": 12
}

def detect_month_from_sheet_name(sname: str) -> Optional[int]:
    up = sname.strip().upper()
    if up in MONTH_NAMES_PT:
        return MONTH_NAMES_PT[up]
    for m_name, m_idx in MONTH_NAMES_PT.items():
        if m_name in up:
            return m_idx
    return None

def parse_cell_int(v) -> Optional[int]:
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return int(round(v))
    s = str(v).strip().replace(",", ".")
    if not s or s in ["-", "—"] or s.startswith("="):
        return None
    try:
        return int(round(float(s)))
    except ValueError:
        return None

def serialize_all_state(db: Session) -> dict:
    meds = db.query(Medication).order_by(Medication.name).all()
    med_id_to_name = {m.id: m.name for m in meds}
    all_logs = db.query(DailyShiftLog).all()
    all_users = db.query(UserAccess).order_by(UserAccess.name).all()
    return {
        "medications": [
            {
                "id": m.id,
                "code": m.code,
                "name": m.name,
                "presentation": m.presentation,
                "is_high_alert": m.is_high_alert,
                "min_stock_alert": m.min_stock_alert,
                "active": m.active,
            }
            for m in meds
        ],
        "logs": [
            {
                "medication_name": med_id_to_name.get(l.medication_id, ""),
                "log_date": l.log_date.isoformat(),
                "sd_initial_balance": l.sd_initial_balance or 0,
                "sd_dispensed": l.sd_dispensed or 0,
                "sd_leftover": l.sd_leftover,
                "sn_dispensed": l.sn_dispensed or 0,
                "sn_leftover": l.sn_leftover,
                "excel_formula_used": l.excel_formula_used or 0,
                "real_total_used": l.real_total_used or 0,
                "has_discrepancy": bool(l.has_discrepancy),
                "discrepancy_reason": l.discrepancy_reason,
                "updated_by": l.updated_by or "Farmácia",
            }
            for l in all_logs
            if l.medication_id in med_id_to_name
        ],
        "users": [
            {
                "id": u.id,
                "name": u.name,
                "username": u.username,
                "role": u.role,
                "crf_or_registration": u.crf_or_registration,
                "pin_code": u.pin_code,
                "shift_default": u.shift_default,
                "active": u.active,
            }
            for u in all_users
        ],
    }

@app.post("/api/login")
def authenticate_user(payload: LoginPayload, db: Session = Depends(get_db)):
    uname = payload.username.strip().lower()
    pwd = payload.password.strip()
    user = db.query(UserAccess).filter_by(username=uname).first()
    if user:
        if not user.active:
            raise HTTPException(status_code=403, detail="Este acesso está bloqueado pelo Administrador.")
        if user.pin_code == pwd:
            return {
                "status": "authenticated",
                "user": {
                    "id": user.id,
                    "name": user.name,
                    "username": user.username,
                    "role": user.role,
                    "shift_default": user.shift_default,
                },
            }
        raise HTTPException(status_code=401, detail="Senha / PIN incorreto.")

    if uname in ["central", "farmacia"] and pwd == "1234":
        return {
            "status": "authenticated",
            "user": {
                "id": 0,
                "name": "Acesso Central (Plantão)",
                "username": "central",
                "role": "Central",
                "shift_default": "AMBOS",
            },
        }
    if uname == "admin" and pwd in ["1234", "admin123"]:
        return {
            "status": "authenticated",
            "user": {
                "id": 1,
                "name": "Coordenação de Farmácia",
                "username": "admin",
                "role": "Admin",
                "shift_default": "AMBOS",
            },
        }

    raise HTTPException(status_code=401, detail="Usuário ou senha inválidos.")

@app.get("/api/health")
def health_check(db: Session = Depends(get_db)):
    return {
        "status": "ok",
        "version": "2.1.0",
        "storage_mode": "postgresql" if IS_PERSISTENT_DB else "sqlite",
        "is_persistent_db": IS_PERSISTENT_DB,
        "medications_count": db.query(Medication).count(),
        "logs_count": db.query(DailyShiftLog).count(),
        "users_count": db.query(UserAccess).count(),
    }

@app.get("/api/medications")
def list_medications(include_inactive: bool = Query(False), db: Session = Depends(get_db)):
    q = db.query(Medication)
    if not include_inactive:
        q = q.filter_by(active=True)
    return q.order_by(Medication.name).all()

@app.post("/api/medications")
def create_medication(payload: MedicationCreatePayload, db: Session = Depends(get_db)):
    clean_name = " ".join(payload.name.strip().upper().split())
    if not clean_name:
        raise HTTPException(status_code=400, detail="Nome do medicamento é obrigatório.")
    existing = db.query(Medication).filter(Medication.name == clean_name).first()
    if existing:
        raise HTTPException(status_code=400, detail="Já existe um medicamento cadastrado com este nome.")

    total_count = db.query(Medication).count()
    code = (payload.code or "").strip().upper() or f"MED-{total_count + 1:03d}"
    if db.query(Medication).filter(Medication.code == code).first():
        code = f"MED-{total_count + 1:03d}-{int(datetime.utcnow().timestamp()) % 1000}"

    med = Medication(
        code=code,
        name=clean_name,
        presentation=payload.presentation,
        is_high_alert=payload.is_high_alert,
        min_stock_alert=payload.min_stock_alert,
        active=True
    )
    db.add(med)
    db.commit()
    db.refresh(med)
    return med

@app.put("/api/medications/{med_id}")
def update_medication(med_id: int, payload: MedicationUpdatePayload, db: Session = Depends(get_db)):
    med = db.query(Medication).filter_by(id=med_id).first()
    if not med and payload.name:
        clean_search = " ".join(payload.name.strip().upper().split())
        med = db.query(Medication).filter_by(name=clean_search).first()
    if not med:
        raise HTTPException(status_code=404, detail="Medicamento não encontrado.")
    if payload.name is not None:
        clean_name = " ".join(payload.name.strip().upper().split())
        if clean_name:
            med.name = clean_name
    if payload.presentation is not None:
        med.presentation = payload.presentation
    if payload.is_high_alert is not None:
        med.is_high_alert = payload.is_high_alert
    if payload.min_stock_alert is not None:
        med.min_stock_alert = payload.min_stock_alert
    if payload.active is not None:
        med.active = payload.active
    db.commit()
    db.refresh(med)
    return med

@app.delete("/api/medications/{med_identifier}")
def delete_medication(med_identifier: str, db: Session = Depends(get_db)):
    med = None
    if med_identifier.isdigit():
        med = db.query(Medication).filter_by(id=int(med_identifier)).first()
    if not med:
        clean_name = " ".join(med_identifier.strip().upper().split())
        med = db.query(Medication).filter(
            (Medication.name == clean_name) | (Medication.code == clean_name)
        ).first()
    if not med:
        return {"status": "deleted", "info": "already_removed"}
    db.query(DailyShiftLog).filter_by(medication_id=med.id).delete(synchronize_session=False)
    db.delete(med)
    db.commit()
    return {"status": "deleted", "deleted_name": med.name}

@app.get("/api/users")
def list_users(db: Session = Depends(get_db)):
    return db.query(UserAccess).order_by(UserAccess.name).all()

@app.post("/api/users")
def create_user(payload: UserCreatePayload, db: Session = Depends(get_db)):
    uname = payload.username.strip().lower()
    if not uname or not payload.name.strip():
        raise HTTPException(status_code=400, detail="Nome e login são obrigatórios.")
    existing = db.query(UserAccess).filter_by(username=uname).first()
    if existing:
        existing.name = payload.name.strip()
        existing.role = payload.role
        existing.crf_or_registration = payload.crf_or_registration
        existing.pin_code = payload.pin_code or "1234"
        existing.shift_default = payload.shift_default
        existing.active = True
        db.commit()
        db.refresh(existing)
        return existing
    user = UserAccess(
        name=payload.name.strip(),
        username=uname,
        role=payload.role,
        crf_or_registration=payload.crf_or_registration,
        pin_code=payload.pin_code or "1234",
        shift_default=payload.shift_default,
        active=True
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user

@app.put("/api/users/password")
def change_user_password(payload: PasswordChangePayload, db: Session = Depends(get_db)):
    uname = payload.username.strip().lower()
    new_pwd = payload.new_password.strip()
    if not uname or not new_pwd:
        raise HTTPException(status_code=400, detail="Usuário e nova senha são obrigatórios.")
    user = db.query(UserAccess).filter_by(username=uname).first()
    if not user:
        default_name = payload.name or ("Coordenação de Farmácia" if uname == "admin" else "Acesso Central (Plantão)" if uname == "central" else uname)
        default_role = payload.role or ("Admin" if uname == "admin" else "Central" if uname == "central" else "Farmacêutico(a)")
        user = UserAccess(
            name=default_name,
            username=uname,
            role=default_role,
            crf_or_registration="PS-ANIL",
            pin_code=new_pwd,
            shift_default="AMBOS",
            active=True,
        )
        db.add(user)
    else:
        user.pin_code = new_pwd
    db.commit()
    db.refresh(user)
    return user

@app.put("/api/users/{user_identifier}")
def update_user(user_identifier: str, payload: UserUpdatePayload, db: Session = Depends(get_db)):
    user = None
    if user_identifier.isdigit():
        user = db.query(UserAccess).filter_by(id=int(user_identifier)).first()
    if not user:
        user = db.query(UserAccess).filter_by(username=user_identifier.strip().lower()).first()
    if not user:
        raise HTTPException(status_code=404, detail="Usuário não encontrado.")
    if payload.name is not None:
        user.name = payload.name.strip()
    if payload.role is not None:
        user.role = payload.role
    if payload.crf_or_registration is not None:
        user.crf_or_registration = payload.crf_or_registration
    if payload.pin_code is not None and payload.pin_code.strip():
        user.pin_code = payload.pin_code.strip()
    if payload.shift_default is not None:
        user.shift_default = payload.shift_default
    if payload.active is not None:
        user.active = payload.active
    db.commit()
    db.refresh(user)
    return user

@app.delete("/api/users/{user_identifier}")
def delete_user(user_identifier: str, db: Session = Depends(get_db)):
    user = None
    if user_identifier.isdigit():
        user = db.query(UserAccess).filter_by(id=int(user_identifier)).first()
    if not user:
        user = db.query(UserAccess).filter_by(username=user_identifier.strip().lower()).first()
    if not user:
        return {"status": "deleted", "info": "already_removed"}
    db.delete(user)
    db.commit()
    return {"status": "deleted", "deleted_username": user.username}

@app.get("/api/sector")
def get_sector(db: Session = Depends(get_db)):
    return db.query(Sector).filter_by(code="FARM-CENTRAL").first() or db.query(Sector).first()

@app.put("/api/sector")
def update_sector(payload: SectorUpdatePayload, db: Session = Depends(get_db)):
    sector = db.query(Sector).first()
    if not sector:
        sector = Sector(code=payload.code or "FARM-CENTRAL", name=payload.name.strip())
        db.add(sector)
    else:
        sector.name = payload.name.strip()
        if payload.code:
            sector.code = payload.code.strip().upper()
    db.commit()
    db.refresh(sector)
    return sector

@app.post("/api/inspect-excel")
async def inspect_excel_sheets(file: UploadFile = File(...)):
    content = await file.read()
    try:
        wb = openpyxl.load_workbook(BytesIO(content), read_only=True, data_only=True)
        return {"filename": file.filename, "sheets": wb.sheetnames}
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Arquivo Excel inválido: {str(e)}")

@app.post("/api/import-excel")
async def import_excel_sheet(
    file: UploadFile = File(...),
    year: int = Form(2026),
    month: Optional[int] = Form(None),
    sheet_name: Optional[str] = Form(None),
    db: Session = Depends(get_db)
):
    content = await file.read()
    try:
        wb = openpyxl.load_workbook(BytesIO(content), data_only=True)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Erro ao abrir planilha .xlsx: {str(e)}")

    sector = db.query(Sector).filter_by(code="FARM-CENTRAL").first()
    if not sector:
        sector = Sector(code="FARM-CENTRAL", name="Farmácia Satélite / Pronto Socorro")
        db.add(sector)
        db.flush()

    existing_meds = {m.name.strip().upper(): m for m in db.query(Medication).all()}
    existing_logs_map = {
        (l.sector_id, l.medication_id, l.log_date): l
        for l in db.query(DailyShiftLog).all()
    }

    sheets_to_process = []
    if sheet_name and sheet_name in wb.sheetnames:
        detected_m = detect_month_from_sheet_name(sheet_name)
        target_month = month or detected_m or 10
        sheets_to_process.append((sheet_name, target_month))
    else:
        for sname in wb.sheetnames:
            if sname.strip().upper() in ["MAPA BASE", "BASE", "MODELO"]:
                continue
            m_num = detect_month_from_sheet_name(sname)
            if m_num:
                sheets_to_process.append((sname, m_num))
        if not sheets_to_process and wb.sheetnames:
            non_base = [s for s in wb.sheetnames if s.strip().upper() not in ["MAPA BASE", "BASE", "MODELO"]]
            chosen_sheet = non_base[0] if non_base else wb.sheetnames[0]
            sheets_to_process.append((chosen_sheet, month or 10))

    new_meds_count = 0
    upserted_logs_count = 0
    logs_per_month: dict[int, int] = {}

    for sname, target_month in sheets_to_process:
        sheet = wb[sname]
        max_r = sheet.max_row or 0
        for r in range(3, max_r + 1):
            val_a = sheet.cell(r, 1).value
            val_c = sheet.cell(r, 3).value
            val_c_norm = str(val_c or "").strip().upper()
            if val_a and str(val_a).strip().upper() != "TOTAL USADO" and not str(val_a).strip().startswith("=") and val_c_norm.startswith("DISPENSAD"):
                med_name = " ".join(str(val_a).strip().upper().split())
                if med_name in ["TOTAL GERAL", "COMPRIMIDO", "CREME", "MEDICAMENTO", "ITEM"]:
                    continue

                med_obj = existing_meds.get(med_name)
                if not med_obj:
                    pres, is_mav = categorize_medication(med_name)
                    code_Candidate = f"MED-{len(existing_meds) + 1:03d}"
                    if db.query(Medication).filter_by(code=code_Candidate).first():
                        code_Candidate = f"MED-{len(existing_meds) + 1:03d}-{r}"
                    med_obj = Medication(
                        code=code_Candidate,
                        name=med_name,
                        presentation=pres,
                        is_high_alert=is_mav,
                        active=True
                    )
                    db.add(med_obj)
                    db.flush()
                    existing_meds[med_name] = med_obj
                    new_meds_count += 1
                elif not med_obj.active:
                    med_obj.active = True

                for col in range(4, 35):
                    raw_day = sheet.cell(2, col).value
                    day_int = parse_cell_int(raw_day)
                    if not day_int or day_int < 1 or day_int > 31:
                        raw_day_r3 = sheet.cell(3, col).value
                        day_int = parse_cell_int(raw_day_r3)
                    if not day_int or day_int < 1 or day_int > 31:
                        day_int = col - 3

                    try:
                        log_dt = date(year, target_month, int(day_int))
                    except ValueError:
                        continue

                    sd_d_raw = parse_cell_int(sheet.cell(r, col).value)
                    sd_l_raw = parse_cell_int(sheet.cell(r + 1, col).value)
                    sn_d_raw = parse_cell_int(sheet.cell(r + 2, col).value)
                    sn_l_raw = parse_cell_int(sheet.cell(r + 3, col).value)

                    has_entry = (
                        (sd_d_raw is not None and sd_d_raw != 0)
                        or (sd_l_raw is not None)
                        or (sn_d_raw is not None and sn_d_raw != 0)
                        or (sn_l_raw is not None)
                    )
                    if not has_entry:
                        continue

                    sd_d = sd_d_raw if sd_d_raw is not None else 0
                    sd_l = sd_l_raw
                    sn_d = sn_d_raw if sn_d_raw is not None else 0
                    sn_l = sn_l_raw

                    calc = compute_shift_metrics(0, sd_d, sd_l, sn_d, sn_l)
                    key = (sector.id, med_obj.id, log_dt)
                    existing_log = existing_logs_map.get(key)

                    if existing_log:
                        existing_log.sd_dispensed = sd_d
                        existing_log.sd_leftover = sd_l
                        existing_log.sn_dispensed = sn_d
                        existing_log.sn_leftover = sn_l
                        existing_log.excel_formula_used = calc["excel_formula_used"]
                        existing_log.real_total_used = calc["real_total_used"]
                        existing_log.has_discrepancy = calc["has_discrepancy"]
                        existing_log.discrepancy_reason = calc["discrepancy_reason"]
                        existing_log.updated_by = f"Importação ({sname})"
                    else:
                        new_log = DailyShiftLog(
                            sector_id=sector.id,
                            medication_id=med_obj.id,
                            log_date=log_dt,
                            sd_initial_balance=0,
                            sd_dispensed=sd_d,
                            sd_leftover=sd_l,
                            sn_dispensed=sn_d,
                            sn_leftover=sn_l,
                            excel_formula_used=calc["excel_formula_used"],
                            real_total_used=calc["real_total_used"],
                            has_discrepancy=calc["has_discrepancy"],
                            discrepancy_reason=calc["discrepancy_reason"],
                            updated_by=f"Importação ({sname})"
                        )
                        db.add(new_log)
                        existing_logs_map[key] = new_log

                    upserted_logs_count += 1
                    logs_per_month[target_month] = logs_per_month.get(target_month, 0) + 1

    db.commit()

    recommended_month = month or 10
    if logs_per_month:
        if recommended_month not in logs_per_month or logs_per_month.get(recommended_month, 0) == 0:
            # Seleciona o mês importado com mais lançamentos
            recommended_month = max(logs_per_month.items(), key=lambda kv: (kv[1], kv[0]))[0]

    state_snapshot = serialize_all_state(db)
    return {
        "status": "imported",
        "sheets_processed": [s[0] for s in sheets_to_process],
        "new_medications_added": new_meds_count,
        "logs_upserted": upserted_logs_count,
        "logs_per_month": logs_per_month,
        "recommended_month": recommended_month,
        "recommended_year": year,
        "state_snapshot": state_snapshot,
    }

@app.get("/api/full-state")
def get_full_state(db: Session = Depends(get_db)):
    return serialize_all_state(db)

@app.post("/api/sync-state")
def sync_full_state(payload: SyncStatePayload, db: Session = Depends(get_db)):
    sector = db.query(Sector).filter_by(code="FARM-CENTRAL").first()
    if not sector:
        sector = Sector(code="FARM-CENTRAL", name="Farmácia Satélite / Pronto Socorro")
        db.add(sector)
        db.flush()

    is_overwrite = (payload.merge_mode or "safe").strip().lower() == "overwrite"
    existing_meds = {m.name.strip().upper(): m for m in db.query(Medication).all()}
    added_meds = 0
    for idx, m_item in enumerate(payload.medications):
        clean_name = " ".join(m_item.name.strip().upper().split())
        if not clean_name:
            continue
        med_obj = existing_meds.get(clean_name)
        if not med_obj:
            code_val = (m_item.code or "").strip().upper() or f"MED-{len(existing_meds) + 1:03d}"
            if db.query(Medication).filter_by(code=code_val).first():
                code_val = f"MED-{len(existing_meds) + 1:03d}-{idx}"
            med_obj = Medication(
                code=code_val,
                name=clean_name,
                presentation=m_item.presentation or "PADRONIZADO",
                is_high_alert=bool(m_item.is_high_alert),
                min_stock_alert=m_item.min_stock_alert or 20,
                active=bool(m_item.active),
            )
            db.add(med_obj)
            db.flush()
            existing_meds[clean_name] = med_obj
            added_meds += 1

    existing_logs_map = {
        (l.sector_id, l.medication_id, l.log_date): l
        for l in db.query(DailyShiftLog).all()
    }
    inserted_logs = 0
    updated_logs = 0
    skipped_existing_logs = 0
    for l_item in payload.logs:
        clean_name = " ".join(l_item.medication_name.strip().upper().split())
        if not clean_name:
            continue
        med_obj = existing_meds.get(clean_name)
        if not med_obj:
            pres, is_mav = categorize_medication(clean_name)
            code_val = f"MED-{len(existing_meds) + 1:03d}"
            if db.query(Medication).filter_by(code=code_val).first():
                code_val = f"MED-{len(existing_meds) + 1:03d}-{int(datetime.utcnow().timestamp()) % 1000}"
            med_obj = Medication(
                code=code_val,
                name=clean_name,
                presentation=pres,
                is_high_alert=is_mav,
                active=True,
            )
            db.add(med_obj)
            db.flush()
            existing_meds[clean_name] = med_obj
            added_meds += 1

        calc = compute_shift_metrics(
            l_item.sd_initial_balance,
            l_item.sd_dispensed,
            l_item.sd_leftover,
            l_item.sn_dispensed,
            l_item.sn_leftover,
        )
        key = (sector.id, med_obj.id, l_item.log_date)
        existing_log = existing_logs_map.get(key)
        if existing_log:
            if is_overwrite:
                existing_log.sd_initial_balance = l_item.sd_initial_balance
                existing_log.sd_dispensed = l_item.sd_dispensed
                existing_log.sd_leftover = l_item.sd_leftover
                existing_log.sn_dispensed = l_item.sn_dispensed
                existing_log.sn_leftover = l_item.sn_leftover
                existing_log.excel_formula_used = calc["excel_formula_used"]
                existing_log.real_total_used = calc["real_total_used"]
                existing_log.has_discrepancy = calc["has_discrepancy"]
                existing_log.discrepancy_reason = calc["discrepancy_reason"]
                existing_log.updated_by = l_item.updated_by
                updated_logs += 1
            else:
                skipped_existing_logs += 1
        else:
            new_log = DailyShiftLog(
                sector_id=sector.id,
                medication_id=med_obj.id,
                log_date=l_item.log_date,
                sd_initial_balance=l_item.sd_initial_balance,
                sd_dispensed=l_item.sd_dispensed,
                sd_leftover=l_item.sd_leftover,
                sn_dispensed=l_item.sn_dispensed,
                sn_leftover=l_item.sn_leftover,
                excel_formula_used=calc["excel_formula_used"],
                real_total_used=calc["real_total_used"],
                has_discrepancy=calc["has_discrepancy"],
                discrepancy_reason=calc["discrepancy_reason"],
                updated_by=l_item.updated_by,
            )
            db.add(new_log)
            existing_logs_map[key] = new_log
            inserted_logs += 1

    existing_users = {u.username.strip().lower(): u for u in db.query(UserAccess).all()}
    deleted_u_set = {u.strip().lower() for u in (payload.deleted_usernames or []) if u}
    if payload.apply_deletions:
        for del_uname in deleted_u_set:
            if del_uname in existing_users and del_uname not in ["admin", "central"]:
                db.delete(existing_users[del_uname])
                del existing_users[del_uname]

    added_users = 0
    for u_item in payload.users:
        uname = u_item.username.strip().lower()
        if not uname or (payload.apply_deletions and uname in deleted_u_set):
            continue
        u_obj = existing_users.get(uname)
        incoming_pin = (u_item.pin_code or "1234").strip() or "1234"
        if u_obj:
            if is_overwrite:
                u_obj.name = u_item.name.strip()
                u_obj.role = u_item.role
                u_obj.crf_or_registration = u_item.crf_or_registration
                u_obj.pin_code = incoming_pin
                u_obj.shift_default = u_item.shift_default or "AMBOS"
                u_obj.active = bool(u_item.active)
            elif (u_obj.pin_code == "1234") and (incoming_pin != "1234"):
                u_obj.pin_code = incoming_pin
        else:
            u_obj = UserAccess(
                name=u_item.name.strip(),
                username=uname,
                role=u_item.role,
                crf_or_registration=u_item.crf_or_registration,
                pin_code=incoming_pin,
                shift_default=u_item.shift_default or "AMBOS",
                active=bool(u_item.active),
            )
            db.add(u_obj)
            db.flush()
            existing_users[uname] = u_obj
            added_users += 1

    if payload.apply_deletions:
        deleted_m_set = {" ".join(m.strip().upper().split()) for m in (payload.deleted_medications or []) if m}
        for del_med_name in deleted_m_set:
            m_del = existing_meds.get(del_med_name)
            if m_del:
                db.query(DailyShiftLog).filter_by(medication_id=m_del.id).delete(synchronize_session=False)
                db.delete(m_del)
                del existing_meds[del_med_name]

    db.commit()
    return {
        "status": "synced",
        "storage_mode": "postgresql" if IS_PERSISTENT_DB else "sqlite",
        "synced_logs": inserted_logs + updated_logs,
        "inserted_logs": inserted_logs,
        "updated_logs": updated_logs,
        "skipped_existing_logs": skipped_existing_logs,
        "added_medications": added_meds,
        "added_users": added_users,
    }

@app.get("/api/monthly-map")
def get_monthly_map(
    year: int = Query(2026),
    month: int = Query(10),
    db: Session = Depends(get_db)
):
    _, days_in_month = calendar.monthrange(year, month)
    start_dt = date(year, month, 1)
    end_dt = date(year, month, days_in_month)

    meds = db.query(Medication).filter_by(active=True).order_by(Medication.name).all()
    logs = db.query(DailyShiftLog).filter(
        DailyShiftLog.log_date >= start_dt,
        DailyShiftLog.log_date <= end_dt
    ).all()

    log_lookup = {(l.medication_id, l.log_date.day): l for l in logs}

    rows = []
    total_saas_month = 0
    total_excel_month = 0
    discrepancy_list = []

    for m in meds:
        days_dict = {}
        med_saas_sum = 0
        med_excel_sum = 0
        med_sd_disp_sum = 0
        med_sn_disp_sum = 0

        for d in range(1, days_in_month + 1):
            l = log_lookup.get((m.id, d))
            if l:
                days_dict[str(d)] = {
                    "sd_initial": l.sd_initial_balance,
                    "sd_dispensed": l.sd_dispensed,
                    "sd_leftover": l.sd_leftover,
                    "sn_dispensed": l.sn_dispensed,
                    "sn_leftover": l.sn_leftover,
                    "excel_used": l.excel_formula_used,
                    "real_used": l.real_total_used,
                    "has_discrepancy": l.has_discrepancy,
                    "discrepancy_reason": l.discrepancy_reason
                }
                med_saas_sum += l.real_total_used
                med_excel_sum += l.excel_formula_used
                med_sd_disp_sum += (l.sd_dispensed or 0)
                med_sn_disp_sum += (l.sn_dispensed or 0)

                if l.has_discrepancy:
                    discrepancy_list.append({
                        "medication_id": m.id,
                        "medication_name": m.name,
                        "is_high_alert": m.is_high_alert,
                        "day": d,
                        "date": l.log_date.isoformat(),
                        "sd_dispensed": l.sd_dispensed,
                        "sd_leftover": l.sd_leftover,
                        "sn_dispensed": l.sn_dispensed,
                        "sn_leftover": l.sn_leftover,
                        "excel_used": l.excel_formula_used,
                        "real_used": l.real_total_used,
                        "reason": l.discrepancy_reason
                    })

        total_saas_month += med_saas_sum
        total_excel_month += med_excel_sum

        rows.append({
            "medication_id": m.id,
            "code": m.code,
            "name": m.name,
            "presentation": m.presentation,
            "is_high_alert": m.is_high_alert,
            "days": days_dict,
            "monthly_saas_total": med_saas_sum,
            "monthly_excel_total": med_excel_sum,
            "monthly_sd_dispensed": med_sd_disp_sum,
            "monthly_sn_dispensed": med_sn_disp_sum
        })

    return {
        "year": year,
        "month": month,
        "days_in_month": days_in_month,
        "summary": {
            "total_saas_used": total_saas_month,
            "total_excel_used": total_excel_month,
            "active_medications": sum(1 for r in rows if r["monthly_saas_total"] > 0 or r["monthly_excel_total"] > 0),
            "discrepancies_count": len(discrepancy_list)
        },
        "discrepancies": discrepancy_list,
        "medications": rows
    }

@app.post("/api/shift-log")
def upsert_shift_log(payload: ShiftUpsertPayload, db: Session = Depends(get_db)):
    sector = db.query(Sector).filter_by(code="FARM-CENTRAL").first()
    if not sector:
        sector = Sector(code="FARM-CENTRAL", name="Farmácia Satélite / Pronto Socorro")
        db.add(sector)
        db.flush()

    med = None
    if payload.medication_id is not None:
        med = db.query(Medication).filter_by(id=payload.medication_id).first()
    if not med and payload.medication_name:
        clean_name = " ".join(payload.medication_name.strip().upper().split())
        med = db.query(Medication).filter_by(name=clean_name).first()
    if not med:
        raise HTTPException(status_code=404, detail="Medicamento não encontrado no banco central.")

    calc = compute_shift_metrics(
        payload.sd_initial_balance,
        payload.sd_dispensed,
        payload.sd_leftover,
        payload.sn_dispensed,
        payload.sn_leftover
    )

    existing = db.query(DailyShiftLog).filter_by(
        sector_id=sector.id,
        medication_id=med.id,
        log_date=payload.log_date
    ).first()

    if existing:
        existing.sd_initial_balance = payload.sd_initial_balance
        existing.sd_dispensed = payload.sd_dispensed
        existing.sd_leftover = payload.sd_leftover
        existing.sn_dispensed = payload.sn_dispensed
        existing.sn_leftover = payload.sn_leftover
        existing.excel_formula_used = calc["excel_formula_used"]
        existing.real_total_used = calc["real_total_used"]
        existing.has_discrepancy = calc["has_discrepancy"]
        existing.discrepancy_reason = calc["discrepancy_reason"]
        existing.notes = payload.notes
        existing.updated_by = payload.updated_by
    else:
        existing = DailyShiftLog(
            sector_id=sector.id,
            medication_id=med.id,
            log_date=payload.log_date,
            sd_initial_balance=payload.sd_initial_balance,
            sd_dispensed=payload.sd_dispensed,
            sd_leftover=payload.sd_leftover,
            sn_dispensed=payload.sn_dispensed,
            sn_leftover=payload.sn_leftover,
            excel_formula_used=calc["excel_formula_used"],
            real_total_used=calc["real_total_used"],
            has_discrepancy=calc["has_discrepancy"],
            discrepancy_reason=calc["discrepancy_reason"],
            notes=payload.notes,
            updated_by=payload.updated_by
        )
        db.add(existing)

    db.commit()
    db.refresh(existing)
    return {"status": "saved", "medication_id": med.id, "calculation": calc}

class BulkShiftUpsertPayload(BaseModel):
    items: list[ShiftUpsertPayload]

@app.post("/api/shift-logs/bulk")
def upsert_shift_logs_bulk(payload: BulkShiftUpsertPayload, db: Session = Depends(get_db)):
    sector = db.query(Sector).filter_by(code="FARM-CENTRAL").first()
    if not sector:
        sector = Sector(code="FARM-CENTRAL", name="Farmácia Satélite / Pronto Socorro")
        db.add(sector)
        db.flush()

    meds_by_id = {m.id: m for m in db.query(Medication).all()}
    meds_by_name = {m.name.strip().upper(): m for m in meds_by_id.values()}
    saved_results = []

    for item in payload.items:
        med = meds_by_id.get(item.medication_id) if item.medication_id is not None else None
        if not med and item.medication_name:
            clean_name = " ".join(item.medication_name.strip().upper().split())
            med = meds_by_name.get(clean_name)
        if not med:
            continue

        calc = compute_shift_metrics(
            item.sd_initial_balance,
            item.sd_dispensed,
            item.sd_leftover,
            item.sn_dispensed,
            item.sn_leftover,
        )
        existing = db.query(DailyShiftLog).filter_by(
            sector_id=sector.id,
            medication_id=med.id,
            log_date=item.log_date,
        ).first()
        if existing:
            existing.sd_initial_balance = item.sd_initial_balance
            existing.sd_dispensed = item.sd_dispensed
            existing.sd_leftover = item.sd_leftover
            existing.sn_dispensed = item.sn_dispensed
            existing.sn_leftover = item.sn_leftover
            existing.excel_formula_used = calc["excel_formula_used"]
            existing.real_total_used = calc["real_total_used"]
            existing.has_discrepancy = calc["has_discrepancy"]
            existing.discrepancy_reason = calc["discrepancy_reason"]
            existing.notes = item.notes
            existing.updated_by = item.updated_by
        else:
            existing = DailyShiftLog(
                sector_id=sector.id,
                medication_id=med.id,
                log_date=item.log_date,
                sd_initial_balance=item.sd_initial_balance,
                sd_dispensed=item.sd_dispensed,
                sd_leftover=item.sd_leftover,
                sn_dispensed=item.sn_dispensed,
                sn_leftover=item.sn_leftover,
                excel_formula_used=calc["excel_formula_used"],
                real_total_used=calc["real_total_used"],
                has_discrepancy=calc["has_discrepancy"],
                discrepancy_reason=calc["discrepancy_reason"],
                notes=item.notes,
                updated_by=item.updated_by,
            )
            db.add(existing)
        saved_results.append({"medication_id": med.id, "log_date": item.log_date.isoformat(), "calculation": calc})

    db.commit()
    return {"status": "saved", "saved_count": len(saved_results), "results": saved_results}

@app.delete("/api/shift-logs")
def clear_shift_logs(
    year: Optional[int] = Query(None),
    month: Optional[int] = Query(None),
    db: Session = Depends(get_db)
):
    q = db.query(DailyShiftLog)
    if year and month:
        _, days_in_month = calendar.monthrange(year, month)
        start_dt = date(year, month, 1)
        end_dt = date(year, month, days_in_month)
        q = q.filter(DailyShiftLog.log_date >= start_dt, DailyShiftLog.log_date <= end_dt)
    deleted = q.delete(synchronize_session=False)
    db.commit()
    return {"status": "cleared", "deleted_logs": deleted}

@app.get("/api/export-excel")
def export_monthly_excel(year: int = Query(2026), month: int = Query(10), db: Session = Depends(get_db)):
    data = get_monthly_map(year=year, month=month, db=db)
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = f"MAPA_{month:02d}_{year}"

    header_fill = PatternFill("solid", fgColor="0F172A")
    header_font = Font(color="FFFFFF", bold=True, size=10)
    total_fill = PatternFill("solid", fgColor="E2E8F0")
    bold_font = Font(bold=True, size=9)

    ws.cell(1, 4, f"MAPA MENSAL DE CONSUMO DE MEDICAMENTOS - {month:02d}/{year}").font = Font(bold=True, size=12)
    ws.cell(2, 1, "MEDICAMENTO").fill = header_fill
    ws.cell(2, 1).font = header_font
    ws.cell(2, 2, "TURNO").fill = header_fill
    ws.cell(2, 2).font = header_font
    ws.cell(2, 3, "MOVIMENTO").fill = header_fill
    ws.cell(2, 3).font = header_font

    for d in range(1, 32):
        c = ws.cell(2, d + 3, d)
        c.fill = header_fill
        c.font = header_font
        c.alignment = Alignment(horizontal="center")

    c_tot = ws.cell(2, 35, "TOTAL MENSAL")
    c_tot.fill = header_fill
    c_tot.font = header_font

    curr_row = 4
    for med in data["medications"]:
        ws.cell(curr_row, 1, med["name"]).font = bold_font
        ws.cell(curr_row, 2, "SD")
        ws.cell(curr_row, 3, "Dispensado")

        ws.cell(curr_row + 1, 3, "Sobra")
        ws.cell(curr_row + 2, 2, "SN")
        ws.cell(curr_row + 2, 3, "Dispensado")
        ws.cell(curr_row + 3, 3, "Sobra")

        ws.cell(curr_row + 4, 1, "TOTAL USADO").font = bold_font
        ws.cell(curr_row + 4, 1).fill = total_fill

        for d in range(1, 32):
            col_idx = d + 3
            d_info = med["days"].get(str(d))
            if d_info:
                if d_info["sd_dispensed"]: ws.cell(curr_row, col_idx, d_info["sd_dispensed"])
                if d_info["sd_leftover"] is not None: ws.cell(curr_row + 1, col_idx, d_info["sd_leftover"])
                if d_info["sn_dispensed"]: ws.cell(curr_row + 2, col_idx, d_info["sn_dispensed"])
                if d_info["sn_leftover"] is not None: ws.cell(curr_row + 3, col_idx, d_info["sn_leftover"])
                ws.cell(curr_row + 4, col_idx, d_info["real_used"]).font = bold_font
            else:
                ws.cell(curr_row + 4, col_idx, 0)
            ws.cell(curr_row + 4, col_idx).fill = total_fill

        ws.cell(curr_row + 4, 35, med["monthly_saas_total"]).font = bold_font
        ws.cell(curr_row + 4, 35).fill = total_fill
        curr_row += 6

    ws.column_dimensions["A"].width = 34
    ws.column_dimensions["B"].width = 8
    ws.column_dimensions["C"].width = 14
    ws.column_dimensions["AI"].width = 16

    stream = BytesIO()
    wb.save(stream)
    stream.seek(0)
    filename = f"MAPA_CONSUMO_{month:02d}_{year}_AUDITADO.xlsx"
    return StreamingResponse(
        stream,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )

