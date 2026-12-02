import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Pill, Download, Search, RefreshCw, Upload, X, CheckCircle2, FileSpreadsheet,
  Settings, Plus, Users, ShieldAlert, Building2, Trash2, UserCheck, BarChart3,
  PieChart, TrendingUp, AlertTriangle, RotateCcw, Lock, LogOut, ShieldCheck, KeyRound, CalendarCheck,
  Database, CloudUpload
} from 'lucide-react';

const API_URL = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? '' : 'http://localhost:8000');
const STORAGE_KEY = 'pharmashift_persistent_state_v2';
const MIGRATED_STORAGE_KEY = 'pharmashift_cloud_migrated_v1';
const AUTH_STORAGE_KEY = 'pharmashift_auth_session_v1';

const DEFAULT_PLANTONISTAS = [
  { id: 101, name: 'Acesso Central (Plantão)', username: 'central', role: 'Central', crf_or_registration: 'PS-ANIL', pin_code: '1234', shift_default: 'AMBOS', active: true },
  { id: 102, name: 'Coordenação de Farmácia', username: 'admin', role: 'Admin', crf_or_registration: 'CRF-MA', pin_code: '1234', shift_default: 'AMBOS', active: true },
  { id: 103, name: 'Plantonista Diurno A (Farmacêutico)', username: 'plantao.sda', role: 'Farmacêutico(a)', crf_or_registration: 'CRF-MA', pin_code: '1234', shift_default: 'SD', active: true },
  { id: 104, name: 'Plantonista Diurno B (Farmacêutico)', username: 'plantao.sdb', role: 'Farmacêutico(a)', crf_or_registration: 'CRF-MA', pin_code: '1234', shift_default: 'SD', active: true },
  { id: 105, name: 'Plantonista Noturno A (Farmacêutico)', username: 'plantao.sna', role: 'Farmacêutico(a)', crf_or_registration: 'CRF-MA', pin_code: '1234', shift_default: 'SN', active: true },
  { id: 106, name: 'Plantonista Noturno B (Farmacêutico)', username: 'plantao.snb', role: 'Farmacêutico(a)', crf_or_registration: 'CRF-MA', pin_code: '1234', shift_default: 'SN', active: true },
  { id: 107, name: 'Técnico(a) de Farmácia (Diurno)', username: 'tecnico.sd', role: 'Técnico(a) de Farmácia', crf_or_registration: 'TEC', pin_code: '1234', shift_default: 'SD', active: true },
  { id: 108, name: 'Técnico(a) de Farmácia (Noturno)', username: 'tecnico.sn', role: 'Técnico(a) de Farmácia', crf_or_registration: 'TEC', pin_code: '1234', shift_default: 'SN', active: true },
];

const MONTHS_LIST = [
  { value: 1, label: 'Janeiro' },
  { value: 2, label: 'Fevereiro' },
  { value: 3, label: 'Março' },
  { value: 4, label: 'Abril' },
  { value: 5, label: 'Maio' },
  { value: 6, label: 'Junho' },
  { value: 7, label: 'Julho' },
  { value: 8, label: 'Agosto' },
  { value: 9, label: 'Setembro' },
  { value: 10, label: 'Outubro' },
  { value: 11, label: 'Novembro' },
  { value: 12, label: 'Dezembro' },
];

const MONTH_NAME_MAP = {
  JANEIRO: 1, FEVEREIRO: 2, MARÇO: 3, MARCO: 3, ABRIL: 4,
  MAIO: 5, JUNHO: 6, JULHO: 7, AGOSTO: 8, SETEMBRO: 9,
  OUTUBRO: 10, NOVEMBRO: 11, DEZEMBRO: 12,
};

function detectMonthFromSheet(sheetName) {
  if (!sheetName) return null;
  const up = sheetName.trim().toUpperCase();
  if (MONTH_NAME_MAP[up]) return MONTH_NAME_MAP[up];
  for (const [k, v] of Object.entries(MONTH_NAME_MAP)) {
    if (up.includes(k)) return v;
  }
  return null;
}

function computeShiftMetricsClient(sdInit, sdDisp, sdLeft, snDisp, snLeft) {
  const d4 = Number(sdDisp || 0);
  const d5 = sdLeft === '' || sdLeft === null || sdLeft === undefined ? null : Number(sdLeft);
  const d6 = Number(snDisp || 0);
  const d7 = snLeft === '' || snLeft === null || snLeft === undefined ? null : Number(snLeft);
  const d5_v = d5 !== null ? d5 : 0;
  const d7_v = d7 !== null ? d7 : 0;

  let excel_raw = 0;
  if (d5_v === d7_v && d4 + d6 === 0) excel_raw = 0;
  else if ((d5 === null || d5_v === 0) && (d7 === null || d7_v === 0)) excel_raw = d4 + d6;
  else if (d5_v > d4) excel_raw = d5_v + d6 - d7_v;
  else excel_raw = d4 + d6 - d7_v;

  const reasons = [];
  const sd_available = Number(sdInit || 0) + d4;
  let sd_used = d4;
  if (d5 !== null) {
    sd_used = sd_available - d5;
    if (sd_used < 0) reasons.push(`Sobra SD (${d5}) > Disponível SD (${sd_available})`);
  }

  const sn_initial = d5 !== null ? d5 : sd_available;
  const sn_available = sn_initial + d6;
  let sn_used = d6;
  if (d7 !== null) {
    sn_used = sn_available - d7;
    if (sn_used < 0) reasons.push(`Sobra SN (${d7}) > Disponível SN (${sn_available})`);
  }

  if (d5 !== null && d5 > 0 && d7 === null && d6 === 0) {
    reasons.push(`Sobra SD (${d5}) registrada sem fechamento de Sobra SN`);
  }
  if (excel_raw < 0) {
    reasons.push(`Fórmula Excel gerou negativo (${excel_raw})`);
  }

  const real_used = Math.max(0, sd_used) + Math.max(0, sn_used);
  return {
    excel_formula_used: excel_raw,
    real_total_used: real_used,
    has_discrepancy: reasons.length > 0,
    discrepancy_reason: reasons.length > 0 ? reasons.join(' | ') : null,
  };
}

function loadLocalSnapshot() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        medications: [],
        logs: [],
        users: DEFAULT_PLANTONISTAS,
        dutyByDate: {},
        deletedUsernames: [],
        deletedMedicationNames: [],
        customPasswords: {},
        lastYear: null,
        lastMonth: null,
      };
    }
    const parsed = JSON.parse(raw);
    const deletedUsernames = Array.isArray(parsed.deletedUsernames) ? parsed.deletedUsernames : [];
    const deletedMedicationNames = Array.isArray(parsed.deletedMedicationNames) ? parsed.deletedMedicationNames : [];
    const customPasswords = parsed.customPasswords && typeof parsed.customPasswords === 'object' ? parsed.customPasswords : {};
    const rawUsers = Array.isArray(parsed.users) && parsed.users.length > 0 ? parsed.users : DEFAULT_PLANTONISTAS;
    const filteredUsers = rawUsers
      .filter((u) => !deletedUsernames.includes((u.username || '').trim().toLowerCase()))
      .map((u) => {
        const uname = (u.username || '').trim().toLowerCase();
        return customPasswords[uname] ? { ...u, pin_code: customPasswords[uname] } : u;
      });

    return {
      medications: Array.isArray(parsed.medications)
        ? parsed.medications.filter((m) => !deletedMedicationNames.includes((m.name || '').trim().toUpperCase()))
        : [],
      logs: Array.isArray(parsed.logs)
        ? parsed.logs.filter((l) => !deletedMedicationNames.includes((l.medication_name || '').trim().toUpperCase()))
        : [],
      users: filteredUsers,
      dutyByDate: parsed.dutyByDate && typeof parsed.dutyByDate === 'object' ? parsed.dutyByDate : {},
      deletedUsernames,
      deletedMedicationNames,
      customPasswords,
      lastYear: parsed.lastYear || null,
      lastMonth: parsed.lastMonth || null,
    };
  } catch {
    return {
      medications: [],
      logs: [],
      users: DEFAULT_PLANTONISTAS,
      dutyByDate: {},
      deletedUsernames: [],
      deletedMedicationNames: [],
      customPasswords: {},
      lastYear: null,
      lastMonth: null,
    };
  }
}

function saveLocalSnapshot(snap) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snap));
  } catch (e) {
    console.warn('Não foi possível salvar cache local:', e);
  }
}

function loadAuthSession() {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveAuthSession(session) {
  try {
    if (!session) localStorage.removeItem(AUTH_STORAGE_KEY);
    else localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
  } catch (e) {
    console.warn('Erro ao salvar sessão:', e);
  }
}

function inspectPendingLocalMigration() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { hasData: false, logsCount: 0, medicationsCount: 0, customUsersCount: 0, customPasswordsCount: 0, snapshot: null };
    }
    const parsed = JSON.parse(raw);
    const logs = Array.isArray(parsed.logs) ? parsed.logs.filter((l) => l?.medication_name && l?.log_date) : [];
    const medications = Array.isArray(parsed.medications) ? parsed.medications.filter((m) => m?.name) : [];
    const defaultUsernames = new Set(DEFAULT_PLANTONISTAS.map((u) => u.username.toLowerCase()));
    const users = Array.isArray(parsed.users) ? parsed.users.filter((u) => u?.username) : [];
    const customUsers = users.filter((u) => !defaultUsernames.has((u.username || '').trim().toLowerCase()));
    const customPasswords = parsed.customPasswords && typeof parsed.customPasswords === 'object' ? parsed.customPasswords : {};
    const customPasswordsCount = Object.entries(customPasswords).filter(([, pwd]) => pwd && String(pwd).trim() !== '1234').length;

    const hasData = logs.length > 0 || customUsers.length > 0 || customPasswordsCount > 0 || medications.length > 0;
    return {
      hasData,
      logsCount: logs.length,
      medicationsCount: medications.length,
      customUsersCount: customUsers.length,
      customPasswordsCount,
      snapshot: parsed,
    };
  } catch {
    return { hasData: false, logsCount: 0, medicationsCount: 0, customUsersCount: 0, customPasswordsCount: 0, snapshot: null };
  }
}

function mergeIncomingSnapshot(incoming, preferredYear, preferredMonth) {
  const current = loadLocalSnapshot();
  const deletedUserSet = new Set([
    ...(current.deletedUsernames || []),
    ...(incoming.deletedUsernames || []),
  ].map((u) => String(u).trim().toLowerCase()));
  (incoming.restoredUsernames || []).forEach((u) => deletedUserSet.delete(String(u).trim().toLowerCase()));

  const deletedMedSet = new Set([
    ...(current.deletedMedicationNames || []),
    ...(incoming.deletedMedicationNames || []),
  ].map((m) => String(m).trim().toUpperCase()));
  (incoming.restoredMedicationNames || []).forEach((m) => deletedMedSet.delete(String(m).trim().toUpperCase()));

  const customPasswords = {
    ...(current.customPasswords || {}),
    ...(incoming.customPasswords || {}),
  };

  const medsByName = new Map();
  current.medications.forEach((m) => {
    const k = m.name.trim().toUpperCase();
    if (!deletedMedSet.has(k)) medsByName.set(k, m);
  });
  (incoming.medications || []).forEach((m) => {
    if (m?.name) {
      const k = m.name.trim().toUpperCase();
      if (!deletedMedSet.has(k)) medsByName.set(k, m);
    }
  });

  const logsByKey = new Map();
  current.logs.forEach((l) => {
    if (l?.medication_name && l?.log_date) {
      const k = l.medication_name.trim().toUpperCase();
      if (!deletedMedSet.has(k)) {
        logsByKey.set(`${k}|${l.log_date}`, l);
      }
    }
  });
  (incoming.logs || []).forEach((l) => {
    if (l?.medication_name && l?.log_date) {
      const k = l.medication_name.trim().toUpperCase();
      if (!deletedMedSet.has(k)) {
        logsByKey.set(`${k}|${l.log_date}`, l);
      }
    }
  });

  const usersByLogin = new Map();
  DEFAULT_PLANTONISTAS.forEach((u) => {
    const uname = u.username.trim().toLowerCase();
    if (!deletedUserSet.has(uname)) {
      usersByLogin.set(uname, {
        ...u,
        pin_code: customPasswords[uname] || u.pin_code || '1234',
      });
    }
  });
  (current.users || []).forEach((u) => {
    if (u?.username) {
      const uname = u.username.trim().toLowerCase();
      if (!deletedUserSet.has(uname)) {
        usersByLogin.set(uname, {
          ...u,
          pin_code: customPasswords[uname] || u.pin_code || '1234',
        });
      }
    }
  });
  (incoming.users || []).forEach((u) => {
    if (u?.username) {
      const uname = u.username.trim().toLowerCase();
      if (!deletedUserSet.has(uname)) {
        const existingLocal = usersByLogin.get(uname);
        usersByLogin.set(uname, {
          ...(existingLocal || {}),
          ...u,
          pin_code: customPasswords[uname] || u.pin_code || existingLocal?.pin_code || '1234',
        });
      }
    }
  });

  const merged = {
    medications: Array.from(medsByName.values()),
    logs: Array.from(logsByKey.values()),
    users: Array.from(usersByLogin.values()),
    dutyByDate: { ...(current.dutyByDate || {}), ...(incoming.dutyByDate || {}) },
    deletedUsernames: Array.from(deletedUserSet),
    deletedMedicationNames: Array.from(deletedMedSet),
    customPasswords,
    lastYear: preferredYear || current.lastYear,
    lastMonth: preferredMonth || current.lastMonth,
  };
  saveLocalSnapshot(merged);
  return merged;
}

function mergeServerMapWithLocalSnapshot(serverMap, targetYear, targetMonth) {
  const snap = loadLocalSnapshot();
  const deletedMedSet = new Set((snap.deletedMedicationNames || []).map((m) => m.trim().toUpperCase()));

  const ymPrefix = `${targetYear}-${String(targetMonth).padStart(2, '0')}-`;
  const monthLocalLogs = (snap.logs || []).filter(
    (l) => l.log_date && l.log_date.startsWith(ymPrefix) && !deletedMedSet.has((l.medication_name || '').trim().toUpperCase())
  );

  const serverActiveLogs = (serverMap?.medications || []).reduce(
    (acc, m) => acc + Object.keys(m.days || {}).length,
    0
  );
  const needsSync =
    (snap.logs?.length > 0 && serverActiveLogs < monthLocalLogs.length) ||
    (snap.deletedUsernames?.length > 0) ||
    (snap.deletedMedicationNames?.length > 0) ||
    (Object.keys(snap.customPasswords || {}).length > 0);

  const daysInMonth = serverMap?.days_in_month || new Date(targetYear, targetMonth, 0).getDate();
  const medsByName = new Map();
  (serverMap?.medications || []).forEach((m) => {
    const key = m.name.trim().toUpperCase();
    if (!deletedMedSet.has(key)) {
      medsByName.set(key, {
        ...m,
        days: { ...(m.days || {}) },
      });
    }
  });

  (snap.medications || []).forEach((sm, idx) => {
    const key = sm.name.trim().toUpperCase();
    if (!deletedMedSet.has(key) && !medsByName.has(key) && sm.active !== false) {
      medsByName.set(key, {
        medication_id: sm.id || 9000 + idx,
        code: sm.code || `MED-${900 + idx}`,
        name: key,
        presentation: sm.presentation || 'PADRONIZADO',
        is_high_alert: Boolean(sm.is_high_alert),
        days: {},
        monthly_saas_total: 0,
        monthly_excel_total: 0,
        monthly_sd_dispensed: 0,
        monthly_sn_dispensed: 0,
      });
    }
  });

  monthLocalLogs.forEach((l) => {
    const key = l.medication_name.trim().toUpperCase();
    if (deletedMedSet.has(key)) return;
    if (!medsByName.has(key)) {
      medsByName.set(key, {
        medication_id: 9500 + medsByName.size,
        code: `MED-${medsByName.size + 1}`,
        name: key,
        presentation: 'PADRONIZADO',
        is_high_alert: false,
        days: {},
        monthly_saas_total: 0,
        monthly_excel_total: 0,
        monthly_sd_dispensed: 0,
        monthly_sn_dispensed: 0,
      });
    }
    const medEntry = medsByName.get(key);
    const dayNum = String(Number(l.log_date.split('-')[2]));
    if (!medEntry.days[dayNum]) {
      const calc = computeShiftMetricsClient(
        l.sd_initial_balance,
        l.sd_dispensed,
        l.sd_leftover,
        l.sn_dispensed,
        l.sn_leftover
      );
      medEntry.days[dayNum] = {
        sd_initial: l.sd_initial_balance || 0,
        sd_dispensed: l.sd_dispensed || 0,
        sd_leftover: l.sd_leftover ?? null,
        sn_dispensed: l.sn_dispensed || 0,
        sn_leftover: l.sn_leftover ?? null,
        excel_used: l.excel_formula_used ?? calc.excel_formula_used,
        real_used: l.real_total_used ?? calc.real_total_used,
        has_discrepancy: l.has_discrepancy ?? calc.has_discrepancy,
        discrepancy_reason: l.discrepancy_reason ?? calc.discrepancy_reason,
      };
    }
  });

  const rows = Array.from(medsByName.values()).sort((a, b) => a.name.localeCompare(b.name));
  let totalSaasMonth = 0;
  let totalExcelMonth = 0;
  const discrepancyList = [];

  rows.forEach((r) => {
    let saasSum = 0;
    let excelSum = 0;
    let sdSum = 0;
    let snSum = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      const info = r.days[String(d)];
      if (info) {
        saasSum += Number(info.real_used || 0);
        excelSum += Number(info.excel_used || 0);
        sdSum += Number(info.sd_dispensed || 0);
        snSum += Number(info.sn_dispensed || 0);
        if (info.has_discrepancy) {
          discrepancyList.push({
            medication_id: r.medication_id,
            medication_name: r.name,
            is_high_alert: r.is_high_alert,
            day: d,
            date: `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
            sd_dispensed: info.sd_dispensed,
            sd_leftover: info.sd_leftover,
            sn_dispensed: info.sn_dispensed,
            sn_leftover: info.sn_leftover,
            excel_used: info.excel_used,
            real_used: info.real_used,
            reason: info.discrepancy_reason,
          });
        }
      }
    }
    r.monthly_saas_total = saasSum;
    r.monthly_excel_total = excelSum;
    r.monthly_sd_dispensed = sdSum;
    r.monthly_sn_dispensed = snSum;
    totalSaasMonth += saasSum;
    totalExcelMonth += excelSum;
  });

  return {
    needsSync,
    map: {
      year: targetYear,
      month: targetMonth,
      days_in_month: daysInMonth,
      summary: {
        total_saas_used: totalSaasMonth,
        total_excel_used: totalExcelMonth,
        active_medications: rows.filter((r) => r.monthly_saas_total > 0 || r.monthly_excel_total > 0).length,
        discrepancies_count: discrepancyList.length,
      },
      discrepancies: discrepancyList,
      medications: rows,
    },
  };
}

export default function App() {
  const now = new Date();
  const initialSnap = loadLocalSnapshot();
  const [authUser, setAuthUser] = useState(() => loadAuthSession());
  const [loginMode, setLoginMode] = useState('central'); // 'central' | 'admin'
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState(null);
  const [loginLoading, setLoginLoading] = useState(false);

  const [year, setYear] = useState(initialSnap.lastYear || now.getFullYear());
  const [month, setMonth] = useState(initialSnap.lastMonth || (now.getMonth() + 1));
  const [selectedDay, setSelectedDay] = useState(now.getDate());
  const [activeTab, setActiveTab] = useState('dashboard');
  const [search, setSearch] = useState('');
  const [onlyMoved, setOnlyMoved] = useState(false);
  const [mapData, setMapData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState(null);

  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [detectedSheets, setDetectedSheets] = useState([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [uploadMonth, setUploadMonth] = useState(initialSnap.lastMonth || (now.getMonth() + 1));
  const [uploadYear, setUploadYear] = useState(initialSnap.lastYear || now.getFullYear());
  const [uploading, setUploading] = useState(false);
  const [uploadResult, setUploadResult] = useState(null);
  const [uploadError, setUploadError] = useState(null);

  // Estados da aba Configurações & Acessos e Plantonistas
  const [settingsSubTab, setSettingsSubTab] = useState('medications');
  const [allMedications, setAllMedications] = useState([]);
  const [usersList, setUsersList] = useState(initialSnap.users || DEFAULT_PLANTONISTAS);
  const [dutyByDate, setDutyByDate] = useState(initialSnap.dutyByDate || {});
  const [sectorInfo, setSectorInfo] = useState({ code: 'FARM-CENTRAL', name: 'Farmácia Satélite / Pronto Socorro' });
  const [activeOperator, setActiveOperator] = useState('Plantonista Diurno A (Farmacêutico) [SD]');
  const [settingsMsg, setSettingsMsg] = useState(null);
  const [showQuickPlantonistaModal, setShowQuickPlantonistaModal] = useState(false);

  // Formulário Novo Medicamento
  const [newMedName, setNewMedName] = useState('');
  const [newMedCode, setNewMedCode] = useState('');
  const [newMedPres, setNewMedPres] = useState('INJETÁVEL / LÍQUIDO');
  const [newMedMav, setNewMedMav] = useState(false);
  const [newMedMinAlert, setNewMedMinAlert] = useState(20);

  // Formulário Novo Acesso / Usuário
  const [newUserName, setNewUserName] = useState('');
  const [newUserLogin, setNewUserLogin] = useState('');
  const [newUserRole, setNewUserRole] = useState('Farmacêutico(a)');
  const [newUserCrf, setNewUserCrf] = useState('');
  const [newUserPin, setNewUserPin] = useState('1234');
  const [newUserShift, setNewUserShift] = useState('SD');

  // Estados para Criar / Mudar Senhas (Central, Admin e Plantonistas)
  const [centralNewPassword, setCentralNewPassword] = useState(
    () => initialSnap.customPasswords?.central || initialSnap.users?.find((u) => u.username === 'central')?.pin_code || '1234'
  );
  const [adminNewPassword, setAdminNewPassword] = useState(
    () => initialSnap.customPasswords?.admin || initialSnap.users?.find((u) => u.username === 'admin')?.pin_code || '1234'
  );
  const [passwordModalUser, setPasswordModalUser] = useState(null);
  const [modalNewPassword, setModalNewPassword] = useState('');

  // Status do Banco Central na Nuvem (Neon PostgreSQL) e Migração Segura de Dados Locais
  const [cloudStatus, setCloudStatus] = useState({
    checked: false,
    isPersistentDb: false,
    storageMode: 'checking',
    logsCount: 0,
    medicationsCount: 0,
    usersCount: 0,
  });
  const isPersistentDbRef = useRef(false);
  const [pendingLocalData, setPendingLocalData] = useState(() => inspectPendingLocalMigration());
  const [migratingLocal, setMigratingLocal] = useState(false);
  const [migrationBannerMsg, setMigrationBannerMsg] = useState(null);
  const [backupLoading, setBackupLoading] = useState(false);

  // Rascunhos digitados no Fechamento de Plantão (preservados ao salvar outras linhas ou atualizar)
  const [shiftDrafts, setShiftDrafts] = useState({});
  const [savingAllDrafts, setSavingAllDrafts] = useState(false);

  // Lista de opções de Plantonistas para o seletor na tela principal
  const plantonistaOptions = useMemo(() => {
    const active = (usersList || []).filter((u) => u.active !== false && u.username !== 'central');
    const list = active.length > 0 ? active : DEFAULT_PLANTONISTAS.filter((u) => u.username !== 'central');
    return list.map((u) => ({
      id: u.id || u.username,
      username: u.username,
      label: `${u.name} [${u.shift_default || 'AMBOS'}]`,
      name: u.name,
      role: u.role,
      shift: u.shift_default || 'AMBOS',
    }));
  }, [usersList]);

  const currentDateKey = `${year}-${String(month).padStart(2, '0')}-${String(selectedDay).padStart(2, '0')}`;
  const loginSelectedPlantonista = dutyByDate[currentDateKey] || activeOperator || (plantonistaOptions[0]?.label ?? 'Plantonista');
  const selectedPlantonistaForDay = authUser?.plantonista || loginSelectedPlantonista;

  const handleSelectPlantonista = (val) => {
    if (authUser) return; // Bloqueado após login: o perfil/plantonista só é escolhido na tela de login
    setActiveOperator(val);
    const updatedDuty = { ...dutyByDate, [currentDateKey]: val };
    setDutyByDate(updatedDuty);
    if (!isPersistentDbRef.current) {
      const snap = loadLocalSnapshot();
      saveLocalSnapshot({ ...snap, dutyByDate: updatedDuty });
    }
  };

  const checkCloudHealth = async () => {
    try {
      const res = await fetch(`${API_URL}/api/health`);
      if (!res.ok) throw new Error('Falha no health check');
      const data = await res.json();
      const isPersistent = Boolean(data.is_persistent_db || data.storage_mode === 'postgresql');
      isPersistentDbRef.current = isPersistent;
      setCloudStatus({
        checked: true,
        isPersistentDb: isPersistent,
        storageMode: data.storage_mode || (isPersistent ? 'postgresql' : 'sqlite'),
        logsCount: data.logs_count || 0,
        medicationsCount: data.medications_count || 0,
        usersCount: data.users_count || 0,
      });
      setPendingLocalData(inspectPendingLocalMigration());
      return isPersistent;
    } catch (err) {
      console.error('Erro ao verificar status do banco:', err);
      isPersistentDbRef.current = false;
      setCloudStatus((prev) => ({
        ...prev,
        checked: true,
        isPersistentDb: false,
        storageMode: 'offline',
      }));
      return false;
    }
  };

  const fetchMonthlyMap = async (targetYear = year, targetMonth = month, persistentOverride = null, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const isCloud = persistentOverride !== null ? persistentOverride : isPersistentDbRef.current;
      const res = await fetch(`${API_URL}/api/monthly-map?year=${targetYear}&month=${targetMonth}`);
      const json = await res.json();

      if (isCloud) {
        // Modo Banco Central (Neon PostgreSQL): o servidor é a única fonte oficial
        setMapData(json);
      } else {
        const { map: mergedMap } = mergeServerMapWithLocalSnapshot(json, targetYear, targetMonth);
        setMapData(mergedMap);
        const snap = loadLocalSnapshot();
        if (snap.lastYear !== targetYear || snap.lastMonth !== targetMonth) {
          saveLocalSnapshot({ ...snap, lastYear: targetYear, lastMonth: targetMonth });
        }
      }
    } catch (err) {
      console.error('Erro ao conectar na API:', err);
      if (!isPersistentDbRef.current) {
        const { map: fallbackMap } = mergeServerMapWithLocalSnapshot(
          { year: targetYear, month: targetMonth, days_in_month: new Date(targetYear, targetMonth, 0).getDate(), medications: [] },
          targetYear,
          targetMonth
        );
        if (fallbackMap) setMapData(fallbackMap);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchSettingsData = async (persistentOverride = null) => {
    try {
      const isCloud = persistentOverride !== null ? persistentOverride : isPersistentDbRef.current;
      const [medsRes, usersRes, secRes] = await Promise.all([
        fetch(`${API_URL}/api/medications?include_inactive=true`),
        fetch(`${API_URL}/api/users`),
        fetch(`${API_URL}/api/sector`),
      ]);

      if (isCloud) {
        if (medsRes.ok) {
          const serverMeds = await medsRes.json();
          setAllMedications(serverMeds.sort((a, b) => a.name.localeCompare(b.name)));
        }
        if (usersRes.ok) {
          const serverUsers = await usersRes.json();
          setUsersList(serverUsers);
          const centralU = serverUsers.find((u) => u.username === 'central');
          const adminU = serverUsers.find((u) => u.username === 'admin');
          if (centralU?.pin_code) setCentralNewPassword(centralU.pin_code);
          if (adminU?.pin_code) setAdminNewPassword(adminU.pin_code);
        }
        if (secRes.ok) {
          const s = await secRes.json();
          if (s) setSectorInfo({ code: s.code, name: s.name });
        }
        return;
      }

      const snap = loadLocalSnapshot();
      const deletedMedSet = new Set((snap.deletedMedicationNames || []).map((m) => m.trim().toUpperCase()));

      if (medsRes.ok) {
        const serverMeds = await medsRes.json();
        const medsByName = new Map();
        serverMeds.forEach((m) => {
          const k = m.name.trim().toUpperCase();
          if (!deletedMedSet.has(k)) medsByName.set(k, m);
        });
        (snap.medications || []).forEach((sm, idx) => {
          const k = sm.name.trim().toUpperCase();
          if (!deletedMedSet.has(k) && !medsByName.has(k)) {
            medsByName.set(k, {
              id: sm.id || 9000 + idx,
              code: sm.code || `MED-${900 + idx}`,
              name: k,
              presentation: sm.presentation || 'PADRONIZADO',
              is_high_alert: Boolean(sm.is_high_alert),
              min_stock_alert: sm.min_stock_alert || 20,
              active: sm.active !== false,
            });
          }
        });
        setAllMedications(Array.from(medsByName.values()).sort((a, b) => a.name.localeCompare(b.name)));
      }
      if (usersRes.ok) {
        const serverUsers = await usersRes.json();
        const mergedSnap = mergeIncomingSnapshot({ users: serverUsers }, year, month);
        setUsersList(mergedSnap.users);
      }
      if (secRes.ok) {
        const s = await secRes.json();
        if (s) setSectorInfo({ code: s.code, name: s.name });
      }
    } catch (err) {
      console.error('Erro ao carregar configurações:', err);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      const isPersistent = await checkCloudHealth();
      if (!active) return;
      await Promise.all([
        fetchMonthlyMap(year, month, isPersistent),
        fetchSettingsData(isPersistent),
      ]);
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!cloudStatus.checked) return;
    fetchMonthlyMap(year, month, cloudStatus.isPersistentDb);
  }, [year, month]);

  // Atualiza automaticamente do banco central ao voltar para a aba (modo silencioso para não apagar rascunhos)
  useEffect(() => {
    const onFocus = () => {
      if (isPersistentDbRef.current) {
        fetchMonthlyMap(year, month, true, true);
        fetchSettingsData(true);
      }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [year, month]);

  const handleDownloadLocalBackup = () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const blob = new Blob([raw], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup_local_farmacia_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error('Erro ao baixar backup local:', err);
    }
  };

  const handleMigrateLocalToCloud = async (mergeMode = 'safe') => {
    const localInfo = inspectPendingLocalMigration();
    if (!localInfo.hasData || !localInfo.snapshot) {
      setPendingLocalData(localInfo);
      return;
    }
    if (mergeMode === 'overwrite') {
      const confirmed = window.confirm(
        'No modo SOBRESCREVER, caso outro computador já tenha salvo algum valor para o mesmo medicamento no mesmo dia, os valores DESTE computador vão prevalecer. Deseja continuar?'
      );
      if (!confirmed) return;
    }

    setMigratingLocal(true);
    setMigrationBannerMsg(null);
    try {
      const snap = localInfo.snapshot;
      const customPwds = snap.customPasswords && typeof snap.customPasswords === 'object' ? snap.customPasswords : {};
      const preparedUsers = (Array.isArray(snap.users) ? snap.users : []).map((u) => {
        const uname = (u.username || '').trim().toLowerCase();
        return {
          name: u.name || uname,
          username: uname,
          role: u.role || 'Farmacêutico(a)',
          crf_or_registration: u.crf_or_registration || null,
          pin_code: customPwds[uname] || u.pin_code || '1234',
          shift_default: u.shift_default || 'AMBOS',
          active: u.active !== false,
        };
      });

      const preparedMeds = (Array.isArray(snap.medications) ? snap.medications : [])
        .filter((m) => m?.name)
        .map((m) => ({
          code: m.code || null,
          name: m.name,
          presentation: m.presentation || 'PADRONIZADO',
          is_high_alert: Boolean(m.is_high_alert),
          min_stock_alert: Number(m.min_stock_alert || 20),
          active: m.active !== false,
        }));

      const preparedLogs = (Array.isArray(snap.logs) ? snap.logs : [])
        .filter((l) => l?.medication_name && l?.log_date)
        .map((l) => ({
          medication_name: l.medication_name,
          log_date: l.log_date,
          sd_initial_balance: Number(l.sd_initial_balance || 0),
          sd_dispensed: Number(l.sd_dispensed || 0),
          sd_leftover: l.sd_leftover === '' || l.sd_leftover === undefined ? null : (l.sd_leftover === null ? null : Number(l.sd_leftover)),
          sn_dispensed: Number(l.sn_dispensed || 0),
          sn_leftover: l.sn_leftover === '' || l.sn_leftover === undefined ? null : (l.sn_leftover === null ? null : Number(l.sn_leftover)),
          notes: l.notes || null,
          updated_by: l.updated_by || 'Migração Local -> Nuvem',
        }));

      const res = await fetch(`${API_URL}/api/sync-state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          medications: preparedMeds,
          logs: preparedLogs,
          users: preparedUsers,
          deleted_usernames: [],
          deleted_medications: [],
          merge_mode: mergeMode,
          apply_deletions: false,
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        throw new Error(result.detail || 'Erro ao enviar dados para o banco central.');
      }

      // Só limpa o cache local antigo DEPOIS de confirmado no Neon PostgreSQL!
      localStorage.setItem(
        MIGRATED_STORAGE_KEY,
        JSON.stringify({ migratedAt: new Date().toISOString(), mergeMode, result })
      );
      localStorage.removeItem(STORAGE_KEY);
      setPendingLocalData(inspectPendingLocalMigration());

      const parts = [];
      if (result.inserted_logs > 0) parts.push(`${result.inserted_logs} lançamentos novos gravados`);
      if (result.updated_logs > 0) parts.push(`${result.updated_logs} lançamentos atualizados`);
      if (result.skipped_existing_logs > 0) parts.push(`${result.skipped_existing_logs} já existentes preservados`);
      if (result.added_medications > 0) parts.push(`${result.added_medications} medicamentos adicionados`);
      if (result.added_users > 0) parts.push(`${result.added_users} plantonistas adicionados`);

      setMigrationBannerMsg({
        type: 'ok',
        text: `Migração para o Banco Central Neon concluída! ${parts.length > 0 ? parts.join(' • ') : 'Todos os registros já estavam sincronizados.'}`,
      });

      await checkCloudHealth();
      await Promise.all([
        fetchMonthlyMap(year, month, true),
        fetchSettingsData(true),
      ]);
    } catch (err) {
      console.error('Erro na migração:', err);
      setMigrationBannerMsg({
        type: 'error',
        text: `Não foi possível enviar os dados locais: ${err.message}. Seus dados locais foram mantidos intactos neste navegador.`,
      });
    } finally {
      setMigratingLocal(false);
    }
  };

  const handleDismissLocalMigration = () => {
    const ok = window.confirm(
      'Deseja descartar os dados antigos salvos localmente NESTE navegador e usar apenas o Banco Central Neon? Recomendamos baixar o Backup (.json) antes se ainda não enviou.'
    );
    if (!ok) return;
    localStorage.setItem(MIGRATED_STORAGE_KEY, JSON.stringify({ dismissedAt: new Date().toISOString() }));
    localStorage.removeItem(STORAGE_KEY);
    setPendingLocalData(inspectPendingLocalMigration());
  };

  const handleDownloadCloudBackup = async () => {
    setBackupLoading(true);
    try {
      const res = await fetch(`${API_URL}/api/full-state`);
      if (!res.ok) throw new Error('Falha ao consultar o banco central');
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `backup_banco_central_farmacia_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setSettingsMsg({ type: 'ok', text: `Backup completo do Banco Central exportado (${data.logs?.length || 0} lançamentos).` });
    } catch (err) {
      setSettingsMsg({ type: 'error', text: `Erro ao gerar backup: ${err.message}` });
    } finally {
      setBackupLoading(false);
    }
  };

  const handleImportJsonBackup = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBackupLoading(true);
    setSettingsMsg(null);
    try {
      const text = await f.text();
      const parsed = JSON.parse(text);
      const res = await fetch(`${API_URL}/api/sync-state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          medications: Array.isArray(parsed.medications) ? parsed.medications : [],
          logs: Array.isArray(parsed.logs) ? parsed.logs : [],
          users: Array.isArray(parsed.users) ? parsed.users : [],
          deleted_usernames: [],
          deleted_medications: [],
          merge_mode: 'safe',
          apply_deletions: false,
        }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.detail || 'Erro ao restaurar backup JSON');
      setSettingsMsg({
        type: 'ok',
        text: `Backup mesclado ao Banco Central! ${result.inserted_logs || 0} lançamentos novos inseridos (${result.skipped_existing_logs || 0} já existentes preservados).`,
      });
      await checkCloudHealth();
      await Promise.all([fetchMonthlyMap(year, month, true), fetchSettingsData(true)]);
    } catch (err) {
      setSettingsMsg({ type: 'error', text: `Erro ao importar backup JSON: ${err.message}` });
    } finally {
      setBackupLoading(false);
    }
  };

  const filteredMedications = useMemo(() => {
    if (!mapData?.medications) return [];
    return mapData.medications.filter((m) => {
      const matchesName = m.name.toLowerCase().includes(search.toLowerCase());
      const hasMovement = !onlyMoved || m.monthly_saas_total > 0 || m.monthly_excel_total > 0;
      return matchesName && hasMovement;
    });
  }, [mapData, search, onlyMoved]);

  const filteredConfigMeds = useMemo(() => {
    return allMedications.filter((m) =>
      m.name.toLowerCase().includes(search.toLowerCase()) ||
      m.code.toLowerCase().includes(search.toLowerCase())
    );
  }, [allMedications, search]);

  // Totais por dia (respeitam busca / filtro de movimentados)
  const dailyTotals = useMemo(() => {
    const n = mapData?.days_in_month || 31;
    const totals = {};
    for (let d = 1; d <= n; d++) {
      totals[d] = { sd: 0, sn: 0, dispensed: 0, used: 0 };
    }
    filteredMedications.forEach((m) => {
      for (let d = 1; d <= n; d++) {
        const l = m.days[String(d)];
        if (!l) continue;
        totals[d].sd += l.sd_dispensed || 0;
        totals[d].sn += l.sn_dispensed || 0;
        totals[d].used += l.real_used || 0;
      }
    });
    for (let d = 1; d <= n; d++) totals[d].dispensed = totals[d].sd + totals[d].sn;
    return totals;
  }, [filteredMedications, mapData]);

  // Indicadores analíticos para os Gráficos do Dashboard
  const dashboardAnalytics = useMemo(() => {
    const meds = mapData?.medications || [];
    const nDays = mapData?.days_in_month || 31;

    let totalSdDisp = 0;
    let totalSnDisp = 0;
    let mavUsed = 0;
    let regularUsed = 0;
    const byPres = {};

    meds.forEach((m) => {
      totalSdDisp += m.monthly_sd_dispensed || 0;
      totalSnDisp += m.monthly_sn_dispensed || 0;
      const used = m.monthly_saas_total || 0;
      if (m.is_high_alert) mavUsed += used;
      else regularUsed += used;

      const p = m.presentation || 'PADRONIZADO';
      if (!byPres[p]) byPres[p] = { count: 0, used: 0, dispensed: 0 };
      byPres[p].count += 1;
      byPres[p].used += used;
      byPres[p].dispensed += (m.monthly_sd_dispensed || 0) + (m.monthly_sn_dispensed || 0);
    });

    const top10Meds = [...meds]
      .filter((m) => m.monthly_saas_total > 0 || (m.monthly_sd_dispensed + m.monthly_sn_dispensed) > 0)
      .sort((a, b) => b.monthly_saas_total - a.monthly_saas_total)
      .slice(0, 10);

    const maxDailyVal = Math.max(
      1,
      ...Array.from({ length: nDays }, (_, i) =>
        Math.max(dailyTotals[i + 1]?.dispensed || 0, dailyTotals[i + 1]?.used || 0)
      )
    );

    const maxTopMed = Math.max(1, ...(top10Meds.map((m) => m.monthly_saas_total)));

    return {
      totalSdDisp,
      totalSnDisp,
      totalDisp: totalSdDisp + totalSnDisp,
      mavUsed,
      regularUsed,
      byPres: Object.entries(byPres),
      top10Meds,
      maxDailyVal,
      maxTopMed,
      nDays,
    };
  }, [mapData, dailyTotals]);

  const getShiftDraftKey = (medId, d = selectedDay, y = year, m = month) => `${y}-${m}-${d}-${medId}`;

  const handleShiftDraftChange = (medId, field, rawValue, savedDayObj) => {
    const key = getShiftDraftKey(medId);
    const base = {
      sd_dispensed: savedDayObj?.sd_dispensed ?? 0,
      sd_leftover: savedDayObj?.sd_leftover ?? '',
      sn_dispensed: savedDayObj?.sn_dispensed ?? 0,
      sn_leftover: savedDayObj?.sn_leftover ?? '',
    };
    setShiftDrafts((prev) => {
      const current = prev[key] || base;
      const updated = { ...current, [field]: rawValue };
      const matchesSaved =
        String(updated.sd_dispensed ?? 0) === String(base.sd_dispensed ?? 0) &&
        String(updated.sd_leftover ?? '') === String(base.sd_leftover ?? '') &&
        String(updated.sn_dispensed ?? 0) === String(base.sn_dispensed ?? 0) &&
        String(updated.sn_leftover ?? '') === String(base.sn_leftover ?? '');
      if (matchesSaved) {
        const next = { ...prev };
        delete next[key];
        return next;
      }
      return { ...prev, [key]: updated };
    });
  };

  const applySavedEntriesToMapState = (prevMap, targetDay, entries) => {
    if (!prevMap?.medications) return prevMap;
    const byMedId = new Map(entries.map((e) => [e.medication_id, e]));
    const daysInMonth = prevMap.days_in_month || 31;
    let totalSaasMonth = 0;
    let totalExcelMonth = 0;
    const discrepancyList = [];

    const nextMeds = prevMap.medications.map((m) => {
      const patch = byMedId.get(m.medication_id);
      const nextDays = patch
        ? { ...m.days, [String(targetDay)]: patch.dayRecord }
        : m.days;

      let saasSum = 0;
      let excelSum = 0;
      let sdSum = 0;
      let snSum = 0;
      for (let d = 1; d <= daysInMonth; d++) {
        const info = nextDays[String(d)];
        if (info) {
          saasSum += Number(info.real_used || 0);
          excelSum += Number(info.excel_used || 0);
          sdSum += Number(info.sd_dispensed || 0);
          snSum += Number(info.sn_dispensed || 0);
          if (info.has_discrepancy) {
            discrepancyList.push({
              medication_id: m.medication_id,
              medication_name: m.name,
              is_high_alert: m.is_high_alert,
              day: d,
              date: `${prevMap.year}-${String(prevMap.month).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
              sd_dispensed: info.sd_dispensed,
              sd_leftover: info.sd_leftover,
              sn_dispensed: info.sn_dispensed,
              sn_leftover: info.sn_leftover,
              excel_used: info.excel_used,
              real_used: info.real_used,
              reason: info.discrepancy_reason,
            });
          }
        }
      }
      totalSaasMonth += saasSum;
      totalExcelMonth += excelSum;

      return {
        ...m,
        days: nextDays,
        monthly_saas_total: saasSum,
        monthly_excel_total: excelSum,
        monthly_sd_dispensed: sdSum,
        monthly_sn_dispensed: snSum,
      };
    });

    return {
      ...prevMap,
      summary: {
        total_saas_used: totalSaasMonth,
        total_excel_used: totalExcelMonth,
        active_medications: nextMeds.filter((r) => r.monthly_saas_total > 0 || r.monthly_excel_total > 0).length,
        discrepancies_count: discrepancyList.length,
      },
      discrepancies: discrepancyList,
      medications: nextMeds,
    };
  };

  const pendingDraftsForCurrentDay = useMemo(() => {
    const prefix = `${year}-${month}-${selectedDay}-`;
    const list = [];
    Object.entries(shiftDrafts).forEach(([k, val]) => {
      if (k.startsWith(prefix)) {
        const medId = Number(k.slice(prefix.length));
        if (!Number.isNaN(medId)) list.push({ key: k, medication_id: medId, draft: val });
      }
    });
    return list;
  }, [shiftDrafts, year, month, selectedDay]);

  const savedCountForCurrentDay = useMemo(() => {
    if (!mapData?.medications) return 0;
    return mapData.medications.filter((m) => Boolean(m.days?.[String(selectedDay)])).length;
  }, [mapData, selectedDay]);

  const handleSaveCell = async (medId, dayObj) => {
    setSavingId(medId);
    try {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(selectedDay).padStart(2, '0')}`;
      const sdInitVal = Number(dayObj.sd_initial || 0);
      const sdDispVal = Number(dayObj.sd_dispensed || 0);
      const sdLeftVal = dayObj.sd_leftover === '' || dayObj.sd_leftover === null || dayObj.sd_leftover === undefined ? null : Number(dayObj.sd_leftover);
      const snDispVal = Number(dayObj.sn_dispensed || 0);
      const snLeftVal = dayObj.sn_leftover === '' || dayObj.sn_leftover === null || dayObj.sn_leftover === undefined ? null : Number(dayObj.sn_leftover);

      const medRow = mapData?.medications?.find((m) => m.medication_id === medId);
      const localCalc = computeShiftMetricsClient(sdInitVal, sdDispVal, sdLeftVal, snDispVal, snLeftVal);

      if (!isPersistentDbRef.current && medRow) {
        mergeIncomingSnapshot(
          {
            medications: [],
            logs: [
              {
                medication_name: medRow.name,
                log_date: dateStr,
                sd_initial_balance: sdInitVal,
                sd_dispensed: sdDispVal,
                sd_leftover: sdLeftVal,
                sn_dispensed: snDispVal,
                sn_leftover: snLeftVal,
                excel_formula_used: localCalc.excel_formula_used,
                real_total_used: localCalc.real_total_used,
                has_discrepancy: localCalc.has_discrepancy,
                discrepancy_reason: localCalc.discrepancy_reason,
                updated_by: selectedPlantonistaForDay,
              },
            ],
          },
          year,
          month
        );
      }

      const res = await fetch(`${API_URL}/api/shift-log`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          medication_id: medId,
          medication_name: medRow?.name || null,
          log_date: dateStr,
          sd_initial_balance: sdInitVal,
          sd_dispensed: sdDispVal,
          sd_leftover: sdLeftVal,
          sn_dispensed: snDispVal,
          sn_leftover: snLeftVal,
          updated_by: selectedPlantonistaForDay,
        }),
      });
      if (!res.ok && isPersistentDbRef.current) {
        const errData = await res.json().catch(() => ({}));
        window.alert(`Erro ao salvar no Banco Central: ${errData.detail || 'Verifique a conexão com a internet e tente novamente.'}`);
        return;
      }
      const respData = res.ok ? await res.json().catch(() => ({})) : {};
      const calc = respData.calculation || localCalc;

      // Atualiza apenas a linha salva no estado sem recarregar a página e sem apagar o que foi digitado nas outras linhas!
      setMapData((prev) =>
        applySavedEntriesToMapState(prev, selectedDay, [
          {
            medication_id: medId,
            dayRecord: {
              sd_initial: sdInitVal,
              sd_dispensed: sdDispVal,
              sd_leftover: sdLeftVal,
              sn_dispensed: snDispVal,
              sn_leftover: snLeftVal,
              excel_used: calc.excel_formula_used,
              real_used: calc.real_total_used,
              has_discrepancy: calc.has_discrepancy,
              discrepancy_reason: calc.discrepancy_reason,
            },
          },
        ])
      );

      const savedKey = getShiftDraftKey(medId);
      setShiftDrafts((prev) => {
        if (!prev[savedKey]) return prev;
        const next = { ...prev };
        delete next[savedKey];
        return next;
      });
    } catch (err) {
      console.error('Erro ao salvar lançamento:', err);
      if (isPersistentDbRef.current) {
        window.alert('Falha de rede ao salvar no Banco Central. Verifique a internet e tente novamente.');
      }
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveAllDraftsForDay = async () => {
    if (pendingDraftsForCurrentDay.length === 0) return;
    setSavingAllDrafts(true);
    try {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(selectedDay).padStart(2, '0')}`;
      const itemsPayload = [];
      const mapEntries = [];
      const localLogs = [];

      pendingDraftsForCurrentDay.forEach(({ medication_id, draft }) => {
        const medRow = mapData?.medications?.find((m) => m.medication_id === medication_id);
        const sdInitVal = Number(draft.sd_initial || 0);
        const sdDispVal = Number(draft.sd_dispensed || 0);
        const sdLeftVal = draft.sd_leftover === '' || draft.sd_leftover === null || draft.sd_leftover === undefined ? null : Number(draft.sd_leftover);
        const snDispVal = Number(draft.sn_dispensed || 0);
        const snLeftVal = draft.sn_leftover === '' || draft.sn_leftover === null || draft.sn_leftover === undefined ? null : Number(draft.sn_leftover);
        const calc = computeShiftMetricsClient(sdInitVal, sdDispVal, sdLeftVal, snDispVal, snLeftVal);

        itemsPayload.push({
          medication_id,
          medication_name: medRow?.name || null,
          log_date: dateStr,
          sd_initial_balance: sdInitVal,
          sd_dispensed: sdDispVal,
          sd_leftover: sdLeftVal,
          sn_dispensed: snDispVal,
          sn_leftover: snLeftVal,
          updated_by: selectedPlantonistaForDay,
        });
        mapEntries.push({
          medication_id,
          dayRecord: {
            sd_initial: sdInitVal,
            sd_dispensed: sdDispVal,
            sd_leftover: sdLeftVal,
            sn_dispensed: snDispVal,
            sn_leftover: snLeftVal,
            excel_used: calc.excel_formula_used,
            real_used: calc.real_total_used,
            has_discrepancy: calc.has_discrepancy,
            discrepancy_reason: calc.discrepancy_reason,
          },
        });
        if (medRow) {
          localLogs.push({
            medication_name: medRow.name,
            log_date: dateStr,
            sd_initial_balance: sdInitVal,
            sd_dispensed: sdDispVal,
            sd_leftover: sdLeftVal,
            sn_dispensed: snDispVal,
            sn_leftover: snLeftVal,
            excel_formula_used: calc.excel_formula_used,
            real_total_used: calc.real_total_used,
            has_discrepancy: calc.has_discrepancy,
            discrepancy_reason: calc.discrepancy_reason,
            updated_by: selectedPlantonistaForDay,
          });
        }
      });

      if (!isPersistentDbRef.current && localLogs.length > 0) {
        mergeIncomingSnapshot({ medications: [], logs: localLogs }, year, month);
      }

      const res = await fetch(`${API_URL}/api/shift-logs/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: itemsPayload }),
      });

      if (!res.ok && isPersistentDbRef.current) {
        const errData = await res.json().catch(() => ({}));
        window.alert(`Erro ao salvar em lote no Banco Central: ${errData.detail || 'Tente novamente.'}`);
        return;
      }

      setMapData((prev) => applySavedEntriesToMapState(prev, selectedDay, mapEntries));
      const clearedKeys = new Set(pendingDraftsForCurrentDay.map((p) => p.key));
      setShiftDrafts((prev) => {
        const next = { ...prev };
        clearedKeys.forEach((k) => delete next[k]);
        return next;
      });
    } catch (err) {
      console.error('Erro ao salvar em lote:', err);
      window.alert('Falha de rede ao salvar as linhas alteradas. Seus dados digitados permanecem na tela — tente novamente.');
    } finally {
      setSavingAllDrafts(false);
    }
  };

  const handleClearLogs = async (onlyCurrentMonth = true) => {
    const label = onlyCurrentMonth
      ? `todos os lançamentos de ${MONTHS_LIST.find((m) => m.value === month)?.label}/${year}`
      : 'TODOS os lançamentos de todos os meses';
    if (!window.confirm(`Tem certeza que deseja zerar ${label}? O catálogo de medicamentos será mantido intacto.`)) {
      return;
    }

    let removedLocal = 0;
    if (!isPersistentDbRef.current) {
      const snap = loadLocalSnapshot();
      const ymPrefix = `${year}-${String(month).padStart(2, '0')}-`;
      const remainingLogs = onlyCurrentMonth
        ? (snap.logs || []).filter((l) => !l.log_date?.startsWith(ymPrefix))
        : [];
      removedLocal = (snap.logs || []).length - remainingLogs.length;
      saveLocalSnapshot({ ...snap, logs: remainingLogs });
    }

    const qs = onlyCurrentMonth ? `?year=${year}&month=${month}` : '';
    const res = await fetch(`${API_URL}/api/shift-logs${qs}`, { method: 'DELETE' });
    if (res.ok) {
      const data = await res.json();
      const countRemoved = Math.max(data.deleted_logs || 0, removedLocal);
      setSettingsMsg({ type: 'ok', text: `Base zerada com sucesso no Banco Central! (${countRemoved} lançamentos removidos).` });
      await checkCloudHealth();
      await fetchMonthlyMap(year, month);
    }
  };

  const handleCreateMedication = async (e) => {
    e.preventDefault();
    setSettingsMsg(null);
    const cleanName = newMedName.trim().toUpperCase().replace(/\s+/g, ' ');
    if (!cleanName) return;
    try {
      const res = await fetch(`${API_URL}/api/medications`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          code: newMedCode || null,
          presentation: newMedPres,
          is_high_alert: newMedMav,
          min_stock_alert: Number(newMedMinAlert || 20),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (isPersistentDbRef.current) {
          setSettingsMsg({ type: 'error', text: data.detail || 'Não foi possível cadastrar o medicamento no Banco Central.' });
          return;
        }
      }
      const savedMed = res.ok
        ? data
        : {
            id: Date.now(),
            code: (newMedCode || '').trim().toUpperCase() || `MED-${allMedications.length + 1}`,
            name: cleanName,
            presentation: newMedPres,
            is_high_alert: newMedMav,
            min_stock_alert: Number(newMedMinAlert || 20),
            active: true,
          };
      if (!isPersistentDbRef.current) {
        mergeIncomingSnapshot(
          {
            medications: [savedMed],
            logs: [],
            restoredMedicationNames: [cleanName],
          },
          year,
          month
        );
      }
      setNewMedName('');
      setNewMedCode('');
      setNewMedMav(false);
      setSettingsMsg({ type: 'ok', text: `Medicamento "${savedMed.name}" (${savedMed.code}) adicionado ao catálogo!` });
      await fetchSettingsData();
      await fetchMonthlyMap(year, month);
    } catch (err) {
      if (isPersistentDbRef.current) {
        setSettingsMsg({ type: 'error', text: 'Erro de conexão ao salvar medicamento no Banco Central.' });
        return;
      }
      const fallbackMed = {
        id: Date.now(),
        code: (newMedCode || '').trim().toUpperCase() || `MED-${allMedications.length + 1}`,
        name: cleanName,
        presentation: newMedPres,
        is_high_alert: newMedMav,
        min_stock_alert: Number(newMedMinAlert || 20),
        active: true,
      };
      mergeIncomingSnapshot({ medications: [fallbackMed], restoredMedicationNames: [cleanName] }, year, month);
      setNewMedName('');
      setNewMedCode('');
      setNewMedMav(false);
      setSettingsMsg({ type: 'ok', text: `Medicamento "${fallbackMed.name}" salvo com sucesso!` });
      await fetchSettingsData();
      await fetchMonthlyMap(year, month);
    }
  };

  const handleToggleMedicationField = async (med, patch) => {
    try {
      const updatedLocal = { ...med, ...patch };
      if (!isPersistentDbRef.current) {
        mergeIncomingSnapshot({ medications: [updatedLocal], logs: [] }, year, month);
      }
      setAllMedications((prev) => prev.map((m) => (m.name === med.name ? updatedLocal : m)));
      await fetch(`${API_URL}/api/medications/${med.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...patch, name: med.name }),
      });
      await fetchSettingsData();
      await fetchMonthlyMap(year, month);
    } catch (err) {
      console.error('Erro ao atualizar medicamento:', err);
    }
  };

  const handleDeleteMedication = async (med) => {
    const cleanName = (med.name || '').trim().toUpperCase();
    if (!window.confirm(`Deseja realmente excluir o medicamento "${cleanName}" do catálogo?`)) {
      return;
    }
    if (!isPersistentDbRef.current) {
      const snap = loadLocalSnapshot();
      const updatedDeletedMeds = Array.from(new Set([...(snap.deletedMedicationNames || []), cleanName]));
      const updatedMeds = (snap.medications || []).filter((m) => (m.name || '').trim().toUpperCase() !== cleanName);
      const updatedLogs = (snap.logs || []).filter((l) => (l.medication_name || '').trim().toUpperCase() !== cleanName);
      saveLocalSnapshot({
        ...snap,
        medications: updatedMeds,
        logs: updatedLogs,
        deletedMedicationNames: updatedDeletedMeds,
      });
    }
    setAllMedications((prev) => prev.filter((m) => (m.name || '').trim().toUpperCase() !== cleanName));
    await fetch(`${API_URL}/api/medications/${encodeURIComponent(med.id || cleanName)}`, {
      method: 'DELETE',
    }).catch(() => {});
    setSettingsMsg({ type: 'ok', text: `Medicamento "${cleanName}" excluído com sucesso!` });
    await fetchSettingsData();
    await fetchMonthlyMap(year, month);
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setSettingsMsg(null);
    const uname = (newUserLogin || newUserName.toLowerCase().replace(/\s+/g, '.').replace(/[^a-z0-9.]/g, '')).trim().toLowerCase();
    const pwdToSave = (newUserPin || '1234').trim() || '1234';
    const fallbackUser = {
      id: Date.now(),
      name: newUserName.trim(),
      username: uname,
      role: newUserRole,
      crf_or_registration: newUserCrf || null,
      pin_code: pwdToSave,
      shift_default: newUserShift,
      active: true,
    };
    try {
      const res = await fetch(`${API_URL}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newUserName,
          username: uname,
          role: newUserRole,
          crf_or_registration: newUserCrf || null,
          pin_code: pwdToSave,
          shift_default: newUserShift,
        }),
      });
      const data = await res.json();
      if (!res.ok && isPersistentDbRef.current) {
        setSettingsMsg({ type: 'error', text: data.detail || 'Erro ao criar cadastro no Banco Central.' });
        return;
      }
      const savedUser = res.ok ? { ...data, pin_code: pwdToSave } : fallbackUser;
      if (!isPersistentDbRef.current) {
        const merged = mergeIncomingSnapshot(
          {
            users: [savedUser],
            restoredUsernames: [uname],
            customPasswords: { [uname]: pwdToSave },
          },
          year,
          month
        );
        setUsersList(merged.users);
      }
      const label = `${savedUser.name} [${savedUser.shift_default || 'AMBOS'}]`;
      handleSelectPlantonista(label);
      setNewUserName('');
      setNewUserLogin('');
      setNewUserCrf('');
      setNewUserPin('1234');
      setShowQuickPlantonistaModal(false);
      setSettingsMsg({
        type: 'ok',
        text: `Cadastro "${savedUser.name}" (@${uname}) criado com senha "${pwdToSave}"!`,
      });
      await fetchSettingsData();
    } catch (err) {
      if (isPersistentDbRef.current) {
        setSettingsMsg({ type: 'error', text: 'Erro de conexão ao criar cadastro no Banco Central.' });
        return;
      }
      const merged = mergeIncomingSnapshot(
        {
          users: [fallbackUser],
          restoredUsernames: [uname],
          customPasswords: { [uname]: pwdToSave },
        },
        year,
        month
      );
      setUsersList(merged.users);
      const label = `${fallbackUser.name} [${fallbackUser.shift_default || 'AMBOS'}]`;
      handleSelectPlantonista(label);
      setNewUserName('');
      setNewUserLogin('');
      setNewUserCrf('');
      setNewUserPin('1234');
      setShowQuickPlantonistaModal(false);
      setSettingsMsg({
        type: 'ok',
        text: `Cadastro "${fallbackUser.name}" (@${uname}) salvo com senha "${pwdToSave}"!`,
      });
    }
  };

  const handleToggleUserActive = async (u) => {
    const uname = (u.username || '').trim().toLowerCase();
    const updatedUser = { ...u, active: !u.active };
    if (!isPersistentDbRef.current) {
      const merged = mergeIncomingSnapshot({ users: [updatedUser] }, year, month);
      setUsersList(merged.users);
    } else {
      setUsersList((prev) => prev.map((item) => (item.username === u.username ? updatedUser : item)));
    }
    await fetch(`${API_URL}/api/users/${encodeURIComponent(uname || u.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: !u.active }),
    }).catch(() => {});
    await fetchSettingsData();
  };

  const handleDeleteUser = async (u) => {
    const uname = (u.username || '').trim().toLowerCase();
    if (uname === 'admin' || uname === 'central') {
      setSettingsMsg({
        type: 'error',
        text: `O perfil principal @${uname} faz parte do sistema e não deve ser excluído. Você pode alterar a senha dele a qualquer momento.`,
      });
      return;
    }
    if (!window.confirm(`Deseja realmente excluir o cadastro de "${u.name}" (@${uname})?`)) {
      return;
    }
    if (!isPersistentDbRef.current) {
      const snap = loadLocalSnapshot();
      const updatedDeletedUsers = Array.from(new Set([...(snap.deletedUsernames || []), uname]));
      const filtered = (snap.users || []).filter(
        (item) => (item.username || '').trim().toLowerCase() !== uname && item.id !== u.id
      );
      saveLocalSnapshot({
        ...snap,
        users: filtered,
        deletedUsernames: updatedDeletedUsers,
      });
      setUsersList(filtered);
    } else {
      setUsersList((prev) => prev.filter((item) => (item.username || '').trim().toLowerCase() !== uname && item.id !== u.id));
    }
    await fetch(`${API_URL}/api/users/${encodeURIComponent(uname || u.id)}`, {
      method: 'DELETE',
    }).catch(() => {});
    setSettingsMsg({ type: 'ok', text: `Cadastro "${u.name}" (@${uname}) excluído com sucesso!` });
    await fetchSettingsData();
  };

  const handleSavePasswordForUser = async (uname, rawNewPwd, displayName, role) => {
    const cleanUname = (uname || '').trim().toLowerCase();
    const cleanPwd = (rawNewPwd || '').trim();
    if (!cleanPwd) {
      setSettingsMsg({ type: 'error', text: 'Digite uma nova senha válida antes de salvar.' });
      return;
    }

    if (isPersistentDbRef.current) {
      try {
        const res = await fetch(`${API_URL}/api/users/password`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: cleanUname,
            new_password: cleanPwd,
            name: displayName,
            role,
          }),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          setSettingsMsg({ type: 'error', text: errData.detail || 'Erro ao atualizar senha no Banco Central.' });
          return;
        }
        if (cleanUname === 'central') setCentralNewPassword(cleanPwd);
        if (cleanUname === 'admin') setAdminNewPassword(cleanPwd);
        setPasswordModalUser(null);
        setModalNewPassword('');
        setSettingsMsg({
          type: 'ok',
          text: `Senha do usuário @${cleanUname} (${displayName || cleanUname}) atualizada no Banco Central para "${cleanPwd}"!`,
        });
        await fetchSettingsData(true);
      } catch {
        setSettingsMsg({ type: 'error', text: 'Erro de rede ao salvar senha no Banco Central.' });
      }
      return;
    }

    const snap = loadLocalSnapshot();
    const updatedCustomPasswords = { ...(snap.customPasswords || {}), [cleanUname]: cleanPwd };
    const existingList = snap.users || DEFAULT_PLANTONISTAS;
    let found = false;
    const updatedUsers = existingList.map((u) => {
      if ((u.username || '').trim().toLowerCase() === cleanUname) {
        found = true;
        return { ...u, pin_code: cleanPwd };
      }
      return u;
    });
    if (!found) {
      updatedUsers.push({
        id: Date.now(),
        name: displayName || (cleanUname === 'admin' ? 'Coordenação de Farmácia' : cleanUname === 'central' ? 'Acesso Central (Plantão)' : cleanUname),
        username: cleanUname,
        role: role || (cleanUname === 'admin' ? 'Admin' : cleanUname === 'central' ? 'Central' : 'Farmacêutico(a)'),
        crf_or_registration: 'PS-ANIL',
        pin_code: cleanPwd,
        shift_default: 'AMBOS',
        active: true,
      });
    }
    saveLocalSnapshot({
      ...snap,
      users: updatedUsers,
      customPasswords: updatedCustomPasswords,
    });
    setUsersList(updatedUsers);
    if (cleanUname === 'central') setCentralNewPassword(cleanPwd);
    if (cleanUname === 'admin') setAdminNewPassword(cleanPwd);
    setPasswordModalUser(null);
    setModalNewPassword('');
    setSettingsMsg({
      type: 'ok',
      text: `Senha do usuário @${cleanUname} (${displayName || cleanUname}) atualizada com sucesso para "${cleanPwd}"!`,
    });

    await fetch(`${API_URL}/api/users/password`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: cleanUname,
        new_password: cleanPwd,
        name: displayName,
        role,
      }),
    }).catch(() => {});
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError(null);
    setLoginLoading(true);
    const uname = loginMode === 'admin' ? 'admin' : 'central';
    const pwd = loginPassword.trim();
    const chosenPlantonista =
      loginMode === 'admin' ? 'Administrador (Coordenação)' : loginSelectedPlantonista;

    try {
      if (isPersistentDbRef.current) {
        // Modo Banco Central: valida sempre no Neon PostgreSQL (compartilhado entre todos os PCs)
        const res = await fetch(`${API_URL}/api/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: uname, password: pwd }),
        });
        const data = await res.json();
        if (res.ok) {
          const sessionObj = {
            mode: loginMode,
            username: data.user.username,
            role: loginMode === 'admin' ? 'Admin' : 'Central',
            name: data.user.name,
            plantonista: chosenPlantonista,
            loggedAt: new Date().toISOString(),
          };
          setAuthUser(sessionObj);
          saveAuthSession(sessionObj);
          setLoginPassword('');
          if (loginMode !== 'admin' && activeTab === 'settings') {
            setActiveTab('dashboard');
          }
          return;
        }
        setLoginError(data.detail || 'Senha / PIN incorreto.');
        return;
      }

      const snap = loadLocalSnapshot();
      const localMatch = (snap.users || usersList || DEFAULT_PLANTONISTAS).find(
        (u) => u.username?.toLowerCase() === uname && u.active !== false
      );
      const customPwd = snap.customPasswords?.[uname];
      const expectedPin = customPwd || localMatch?.pin_code || '1234';

      if (pwd === expectedPin) {
        const sessionObj = {
          mode: loginMode,
          username: uname,
          role: loginMode === 'admin' ? 'Admin' : 'Central',
          name: loginMode === 'admin' ? 'Administrador (Coordenação)' : 'Acesso Central (Plantão)',
          plantonista: chosenPlantonista,
          loggedAt: new Date().toISOString(),
        };
        setAuthUser(sessionObj);
        saveAuthSession(sessionObj);
        setLoginPassword('');
        if (loginMode !== 'admin' && activeTab === 'settings') {
          setActiveTab('dashboard');
        }
        return;
      }

      if (!customPwd) {
        const res = await fetch(`${API_URL}/api/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username: uname, password: pwd }),
        });
        const data = await res.json();
        if (res.ok) {
          const sessionObj = {
            mode: loginMode,
            username: data.user.username,
            role: loginMode === 'admin' ? 'Admin' : 'Central',
            name: data.user.name,
            plantonista: chosenPlantonista,
            loggedAt: new Date().toISOString(),
          };
          setAuthUser(sessionObj);
          saveAuthSession(sessionObj);
          setLoginPassword('');
          if (loginMode !== 'admin' && activeTab === 'settings') {
            setActiveTab('dashboard');
          }
          return;
        }
      }
      setLoginError('Senha / PIN incorreto.');
    } catch {
      setLoginError('Falha ao conectar ao servidor. Verifique a conexão.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = () => {
    setAuthUser(null);
    saveAuthSession(null);
    setLoginPassword('');
    setLoginError(null);
    if (activeTab === 'settings') {
      setActiveTab('dashboard');
    }
  };

  const handleSaveSector = async (e) => {
    e.preventDefault();
    setSettingsMsg(null);
    const res = await fetch(`${API_URL}/api/sector`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sectorInfo),
    });
    if (res.ok) {
      setSettingsMsg({ type: 'ok', text: 'Dados da unidade/setor atualizados com sucesso!' });
      await fetchSettingsData();
    }
  };

  const handleFileChange = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploadFile(f);
    setUploadResult(null);
    setUploadError(null);

    const formData = new FormData();
    formData.append('file', f);
    try {
      const res = await fetch(`${API_URL}/api/inspect-excel`, {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (data.sheets) {
        setDetectedSheets(data.sheets);
        setSelectedSheet('');
        const detectedMonths = data.sheets.map(detectMonthFromSheet).filter(Boolean);
        if (detectedMonths.length > 0 && !detectedMonths.includes(uploadMonth)) {
          setUploadMonth(detectedMonths[detectedMonths.length - 1]);
        }
      }
    } catch (err) {
      console.error('Erro ao inspecionar abas do Excel:', err);
    }
  };

  const handleConfirmImport = async (e) => {
    e.preventDefault();
    if (!uploadFile) return;
    setUploading(true);
    setUploadResult(null);
    setUploadError(null);
    try {
      const formData = new FormData();
      formData.append('file', uploadFile);
      formData.append('year', String(uploadYear));
      formData.append('month', String(uploadMonth));
      if (selectedSheet) {
        formData.append('sheet_name', selectedSheet);
      }

      const res = await fetch(`${API_URL}/api/import-excel`, {
        method: 'POST',
        body: formData,
      });
      const json = await res.json();
      if (!res.ok) {
        setUploadError(json.detail || 'Erro ao processar a planilha.');
        return;
      }

      const targetY = json.recommended_year || uploadYear;
      const targetM = json.recommended_month || uploadMonth;

      if (!isPersistentDbRef.current && json.state_snapshot) {
        mergeIncomingSnapshot(json.state_snapshot, targetY, targetM);
      }

      setUploadResult(json);
      setUploadMonth(targetM);
      setYear(targetY);
      setMonth(targetM);
      await checkCloudHealth();
      await fetchMonthlyMap(targetY, targetM);
      await fetchSettingsData();
    } catch (err) {
      console.error('Erro ao importar planilha:', err);
      setUploadError('Falha ao enviar ou salvar os dados da planilha. Verifique o formato do arquivo (.xlsx).');
    } finally {
      setUploading(false);
    }
  };

  if (!authUser) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-emerald-50/40 to-sky-50/50 flex flex-col items-center justify-center p-4 gap-4 text-slate-800">
        {cloudStatus.isPersistentDb && pendingLocalData.hasData && (
          <div className="max-w-md w-full bg-amber-50 border border-amber-300 rounded-2xl p-4 shadow-md space-y-2.5">
            <div className="flex items-start gap-2.5">
              <CloudUpload className="w-5 h-5 text-amber-700 shrink-0 mt-0.5"/>
              <div className="text-xs text-amber-900 space-y-1">
                <p className="font-bold text-sm text-amber-950">
                  Dados salvos localmente neste computador encontrados!
                </p>
                <p>
                  Encontramos <strong>{pendingLocalData.logsCount}</strong> lançamentos
                  {pendingLocalData.customUsersCount > 0 ? `, ${pendingLocalData.customUsersCount} plantonistas` : ''}
                  {pendingLocalData.customPasswordsCount > 0 ? ` e ${pendingLocalData.customPasswordsCount} senha(s) personalizada(s)` : ''} salvos apenas neste navegador.
                </p>
                <p className="text-[11px] text-amber-800">
                  Clique abaixo para enviar tudo com segurança para o <strong>Banco Central na Nuvem (Neon)</strong> sem apagar dados de outros computadores.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={migratingLocal}
                onClick={() => handleMigrateLocalToCloud('safe')}
                className="flex-1 flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-3 py-2 rounded-xl text-xs font-bold shadow-sm transition"
              >
                <CloudUpload className="w-4 h-4"/>
                {migratingLocal ? 'Enviando...' : 'Enviar para o Banco Central'}
              </button>
              <button
                type="button"
                onClick={handleDownloadLocalBackup}
                className="flex items-center gap-1 bg-white hover:bg-amber-100 border border-amber-300 text-amber-900 px-3 py-2 rounded-xl text-xs font-bold transition"
                title="Baixar cópia de segurança em arquivo JSON antes de enviar"
              >
                <Download className="w-3.5 h-3.5"/>
                Backup
              </button>
            </div>
          </div>
        )}

        {migrationBannerMsg && (
          <div
            className={`max-w-md w-full p-3.5 rounded-2xl border text-xs font-medium flex items-start justify-between gap-2 shadow-sm ${
              migrationBannerMsg.type === 'ok'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-rose-50 border-rose-300 text-rose-900'
            }`}
          >
            <span>{migrationBannerMsg.text}</span>
            <button type="button" onClick={() => setMigrationBannerMsg(null)} className="opacity-60 hover:opacity-100">
              <X className="w-4 h-4"/>
            </button>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-3xl shadow-xl max-w-md w-full p-7 space-y-6">
          <div className="text-center space-y-2">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto shadow-sm">
              <Pill className="w-7 h-7"/>
            </div>
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Farmácia Hospitalar
            </h1>
            <p className="text-xs text-slate-500">
              {sectorInfo.name} • Código: <span className="font-semibold text-slate-700">{sectorInfo.code}</span>
            </p>
            {cloudStatus.checked && (
              <div className="pt-1 flex justify-center">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                    cloudStatus.isPersistentDb
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                  }`}
                >
                  <Database className="w-3.5 h-3.5"/>
                  {cloudStatus.isPersistentDb
                    ? 'Banco Central na Nuvem Conectado (Neon)'
                    : 'Modo Local (Sem Banco Central)'}
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3 p-1.5 bg-slate-100 rounded-2xl border border-slate-200">
            <button
              type="button"
              onClick={() => {
                setLoginMode('central');
                setLoginError(null);
              }}
              className={`flex flex-col items-center gap-1 py-3 px-3 rounded-xl text-xs font-bold transition ${
                loginMode === 'central'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-white/60'
              }`}
            >
              <UserCheck className="w-5 h-5"/>
              <span>Login Central</span>
              <span className={`text-[10px] font-normal ${loginMode === 'central' ? 'text-emerald-100' : 'text-slate-400'}`}>
                Plantão / Farmácia
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setLoginMode('admin');
                setLoginError(null);
              }}
              className={`flex flex-col items-center gap-1 py-3 px-3 rounded-xl text-xs font-bold transition ${
                loginMode === 'admin'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-white/60'
              }`}
            >
              <ShieldCheck className="w-5 h-5"/>
              <span>Administrador</span>
              <span className={`text-[10px] font-normal ${loginMode === 'admin' ? 'text-slate-300' : 'text-slate-400'}`}>
                Coordenação / Gestão
              </span>
            </button>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 font-medium">Usuário selecionado:</span>
                <span className="font-mono font-bold text-slate-800 bg-white px-2 py-0.5 rounded border border-slate-200">
                  @{loginMode === 'admin' ? 'admin' : 'central'}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                {loginMode === 'central'
                  ? 'Acesso para lançamento de plantões SD/SN, mapa mensal e seleção do plantonista do dia.'
                  : 'Acesso administrativo total a medicamentos, cadastro de plantonistas e manutenção.'}
              </p>
            </div>

            {loginMode === 'central' ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-emerald-600"/>
                  Escolha o Plantonista em Plantão ({selectedDay}/{String(month).padStart(2, '0')})
                </label>
                <select
                  value={loginSelectedPlantonista}
                  onChange={(e) => handleSelectPlantonista(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {plantonistaOptions.map((opt) => (
                    <option key={opt.id} value={opt.label}>
                      {opt.name} — Turno: {opt.shift} ({opt.role})
                    </option>
                  ))}
                </select>
                <span className="text-[11px] text-slate-400 mt-1 block">
                  O plantonista e o perfil ficam fixos durante a sessão após o login.
                </span>
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-slate-900/5 border border-slate-200 flex items-center gap-2 text-xs text-slate-700 font-semibold">
                <ShieldCheck className="w-4 h-4 text-slate-900 shrink-0"/>
                <span>Perfil selecionado: Administrador (Coordenação de Farmácia)</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-slate-500"/>
                Senha / PIN de Acesso ({loginMode === 'admin' ? 'Administrador' : 'Central'})
              </label>
              <input
                type="password"
                required
                autoFocus
                placeholder="Digite a senha / PIN (Padrão: 1234)"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <span className="text-[11px] text-slate-400 mt-1 block">
                PIN padrão inicial: <strong className="text-slate-600">1234</strong> (alterável pelo Administrador em Configurações)
              </span>
            </div>

            {loginError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0"/>
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loginLoading}
              className={`w-full py-3 rounded-xl text-sm font-bold text-white shadow-md transition flex items-center justify-center gap-2 ${
                loginMode === 'admin'
                  ? 'bg-slate-900 hover:bg-slate-800'
                  : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              <Lock className="w-4 h-4"/>
              {loginLoading
                ? 'Autenticando...'
                : loginMode === 'admin'
                ? 'Entrar como Administrador'
                : 'Entrar no Sistema Central'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col">
      <header className="border-b border-slate-200 bg-white/95 backdrop-blur px-6 py-4 flex flex-wrap items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-600">
            <Pill className="w-6 h-6"/>
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg font-bold tracking-tight text-slate-900">
                Farmácia Hospitalar • {sectorInfo.name}
              </h1>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                  authUser.role === 'Admin'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                }`}
              >
                {authUser.role === 'Admin' ? '🛡️ Administrador' : '🏥 Acesso Central'}
              </span>
              {cloudStatus.checked && (
                <span
                  title={
                    cloudStatus.isPersistentDb
                      ? 'Todos os computadores compartilham o mesmo Banco Central PostgreSQL (Neon) em tempo real.'
                      : 'Armazenamento local ativo. Configure DATABASE_URL na Vercel para sincronizar entre computadores.'
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                    cloudStatus.isPersistentDb
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      : 'bg-amber-50 text-amber-800 border-amber-300'
                  }`}
                >
                  <Database className="w-3 h-3"/>
                  {cloudStatus.isPersistentDb ? 'Banco Central (Nuvem)' : 'Modo Local'}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Setor: <span className="font-semibold text-slate-700">{sectorInfo.code}</span> • Identificação ativa: <span className="font-bold text-emerald-700">{selectedPlantonistaForDay}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Exibição fixa (somente leitura) do Plantonista/Perfil escolhido na tela de Login */}
          <div
            className="flex items-center gap-2 bg-emerald-50/90 border border-emerald-300 rounded-xl px-3.5 py-2 text-xs shadow-sm"
            title="Perfil definido na tela de login. Para trocar, clique em Sair."
          >
            <CalendarCheck className="w-4 h-4 text-emerald-600 shrink-0"/>
            <span className="text-emerald-900 font-medium whitespace-nowrap">
              Plantonista:
            </span>
            <span className="font-bold text-slate-900 bg-white border border-emerald-200 rounded-lg px-2.5 py-0.5">
              {selectedPlantonistaForDay}
            </span>
          </div>

          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-800 font-medium shadow-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            {MONTHS_LIST.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label} / {year}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              checkCloudHealth();
              fetchMonthlyMap(year, month);
              fetchSettingsData();
            }}
            title="Sincronizar e buscar últimos dados salvos no Banco Central"
            className="flex items-center gap-1.5 bg-white hover:bg-slate-50 border border-slate-300 text-slate-700 px-3 py-2 rounded-lg text-xs font-bold transition shadow-sm"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-emerald-600' : ''}`}/>
            Atualizar
          </button>

          <button
            onClick={() => {
              setShowUploadModal(true);
              setUploadResult(null);
            }}
            className="flex items-center gap-2 bg-sky-600 hover:bg-sky-700 text-white px-3.5 py-2 rounded-lg text-xs font-bold transition shadow-sm"
          >
            <Upload className="w-4 h-4"/>
            Importar (.xlsx)
          </button>

          <a
            href={`${API_URL}/api/export-excel?year=${year}&month=${month}`}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 rounded-lg text-xs font-bold transition shadow-sm"
          >
            <Download className="w-4 h-4"/>
            Exportar (.xlsx)
          </a>

          {authUser.role === 'Admin' && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('settings');
                setSettingsSubTab('users');
                setSettingsMsg(null);
              }}
              title="Gerenciar Senhas, Plantonistas e Cadastros"
              className="flex items-center gap-1.5 bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 px-3 py-2 rounded-lg text-xs font-bold transition shadow-sm"
            >
              <KeyRound className="w-3.5 h-3.5"/>
              Senhas & Cadastros
            </button>
          )}

          <button
            type="button"
            onClick={handleLogout}
            title="Encerrar sessão e voltar para a tela de login"
            className="flex items-center gap-1.5 bg-slate-100 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 border border-slate-200 text-slate-700 px-3 py-2 rounded-lg text-xs font-semibold transition"
          >
            <LogOut className="w-3.5 h-3.5"/>
            Sair
          </button>
        </div>
      </header>

      {passwordModalUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-emerald-600"/>
                <h2 className="text-base font-bold text-slate-900">
                  Mudar Senha de Acesso
                </h2>
              </div>
              <button
                onClick={() => setPasswordModalUser(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5"/>
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSavePasswordForUser(
                  passwordModalUser.username,
                  modalNewPassword,
                  passwordModalUser.name,
                  passwordModalUser.role
                );
              }}
              className="space-y-4"
            >
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                <p className="text-slate-500">
                  Alterando senha do cadastro: <strong className="text-slate-900">{passwordModalUser.name}</strong>
                </p>
                <p className="text-slate-500">
                  Login: <span className="font-mono font-bold text-emerald-700">@{passwordModalUser.username}</span> • Senha atual: <span className="font-mono font-bold text-slate-800">{passwordModalUser.pin_code || '1234'}</span>
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nova Senha / PIN *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Digite a nova senha..."
                  value={modalNewPassword}
                  onChange={(e) => setModalNewPassword(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPasswordModalUser(null)}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white shadow-sm"
                >
                  Salvar Nova Senha
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showUploadModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 space-y-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="w-5 h-5 text-sky-600"/>
                <h2 className="text-base font-bold text-slate-900">
                  Importar Planilha de Dispensação (.xlsx)
                </h2>
              </div>
              <button
                onClick={() => setShowUploadModal(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5"/>
              </button>
            </div>

            <form onSubmit={handleConfirmImport} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  Selecione sua planilha (.xlsx) no padrão MAPA CONSUMO
                </label>
                <input
                  type="file"
                  accept=".xlsx"
                  onChange={handleFileChange}
                  className="w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-sky-600 file:text-white hover:file:bg-sky-700 bg-slate-50 border border-slate-200 rounded-lg p-1.5"
                />
              </div>

              {detectedSheets.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Abas encontradas no arquivo:
                  </label>
                  <select
                    value={selectedSheet}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedSheet(val);
                      const detectedM = detectMonthFromSheet(val);
                      if (detectedM) setUploadMonth(detectedM);
                    }}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-800"
                  >
                    <option value="">Importar todas as abas mensais automaticamente (JANEIRO, OUTUBRO, NOVEMBRO...)</option>
                    {detectedSheets.map((s) => (
                      <option key={s} value={s}>
                        Apenas a aba: {s}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Mês de Referência
                  </label>
                  <select
                    value={uploadMonth}
                    onChange={(e) => setUploadMonth(Number(e.target.value))}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-800"
                  >
                    {MONTHS_LIST.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Ano
                  </label>
                  <input
                    type="number"
                    value={uploadYear}
                    onChange={(e) => setUploadYear(Number(e.target.value))}
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-800"
                  />
                </div>
              </div>

              {uploadError && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5"/>
                  <div>
                    <p className="font-bold text-rose-900">Erro na importação</p>
                    <p className="mt-1">{uploadError}</p>
                  </div>
                </div>
              )}

              {uploadResult && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5"/>
                  <div>
                    <p className="font-bold text-emerald-900">Planilha importada, auditada e salva com sucesso!</p>
                    <p className="mt-1">
                      Abas processadas: <strong>{uploadResult.sheets_processed?.join(', ')}</strong>
                    </p>
                    <p>
                      Lançamentos SD/SN gravados: <strong>{uploadResult.logs_upserted}</strong> • Novos medicamentos: <strong>{uploadResult.new_medications_added}</strong>
                    </p>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowUploadModal(false)}
                  className="px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-medium text-slate-700"
                >
                  {uploadResult ? 'Ver Mapa Importado' : 'Fechar'}
                </button>
                <button
                  type="submit"
                  disabled={!uploadFile || uploading}
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-xs font-bold text-white"
                >
                  {uploading ? 'Importando...' : 'Importar Agora'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {cloudStatus.isPersistentDb && pendingLocalData.hasData && (
        <div className="px-6 pt-4">
          <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 shadow-sm flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-start gap-3 max-w-3xl">
              <div className="p-2 rounded-xl bg-amber-100 text-amber-800 shrink-0 mt-0.5">
                <CloudUpload className="w-5 h-5"/>
              </div>
              <div className="text-xs text-amber-900 space-y-1">
                <h3 className="text-sm font-bold text-amber-950">
                  Migração Segura Disponível: este computador possui dados locais ainda não enviados ao Banco Central
                </h3>
                <p>
                  Foram encontrados <strong>{pendingLocalData.logsCount}</strong> lançamentos de plantão
                  {pendingLocalData.medicationsCount > 0 ? `, ${pendingLocalData.medicationsCount} itens de catálogo` : ''}
                  {pendingLocalData.customUsersCount > 0 ? ` e ${pendingLocalData.customUsersCount} plantonistas` : ''} salvos apenas neste navegador.
                  Clique em <strong>Enviar e Mesclar (Seguro)</strong> para unificar tudo no banco geral <strong>Neon PostgreSQL</strong> sem perder o que outros computadores já enviaram.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={migratingLocal}
                onClick={() => handleMigrateLocalToCloud('safe')}
                className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white px-4 py-2 rounded-xl text-xs font-bold shadow-sm transition"
              >
                <CloudUpload className="w-4 h-4"/>
                {migratingLocal ? 'Enviando...' : 'Enviar e Mesclar (Seguro)'}
              </button>
              <button
                type="button"
                disabled={migratingLocal}
                onClick={() => handleMigrateLocalToCloud('overwrite')}
                title="Use apenas se este computador for a versão principal e quiser substituir datas em conflito"
                className="flex items-center gap-1.5 bg-amber-100 hover:bg-amber-200 border border-amber-400 text-amber-950 px-3 py-2 rounded-xl text-xs font-bold transition"
              >
                Enviar Sobrescrevendo Conflitos
              </button>
              <button
                type="button"
                onClick={handleDownloadLocalBackup}
                className="flex items-center gap-1.5 bg-white hover:bg-slate-50 border border-amber-300 text-amber-900 px-3 py-2 rounded-xl text-xs font-bold transition"
              >
                <Download className="w-3.5 h-3.5"/>
                Baixar Backup (.json)
              </button>
              <button
                type="button"
                onClick={handleDismissLocalMigration}
                title="Descartar cache antigo deste navegador"
                className="text-amber-700 hover:text-rose-700 px-2 py-2 text-xs font-semibold"
              >
                Descartar
              </button>
            </div>
          </div>
        </div>
      )}

      {migrationBannerMsg && (
        <div className="px-6 pt-3">
          <div
            className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
              migrationBannerMsg.type === 'ok'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                : 'bg-rose-50 border-rose-300 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {migrationBannerMsg.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0"/>
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0"/>
              )}
              <span>{migrationBannerMsg.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setMigrationBannerMsg(null)}
              className="opacity-70 hover:opacity-100"
            >
              <X className="w-4 h-4"/>
            </button>
          </div>
        </div>
      )}

      {mapData && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 px-6 py-4 bg-slate-100/70 border-b border-slate-200">
          <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-sm">
            <span className="text-xs font-medium text-slate-500">Consumo Real Auditado (SaaS)</span>
            <p className="text-2xl font-bold text-emerald-600 mt-1">
              {mapData.summary.total_saas_used.toLocaleString('pt-BR')} un.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-sm">
            <span className="text-xs font-medium text-slate-500">Total Dispensado no Mês (SD + SN)</span>
            <p className="text-2xl font-bold text-sky-600 mt-1">
              {dashboardAnalytics.totalDisp.toLocaleString('pt-BR')} un.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-white border border-slate-200 shadow-sm">
            <span className="text-xs font-medium text-slate-500">Itens com Movimentação no Mês</span>
            <p className="text-2xl font-bold text-indigo-600 mt-1">
              {mapData.summary.active_medications} / {mapData.medications.length}
            </p>
          </div>
          <div className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 shadow-sm">
            <span className="text-xs font-medium text-amber-800">Divergências de Sobra Detectadas</span>
            <p className="text-2xl font-bold text-amber-600 mt-1">
              {mapData.summary.discrepancies_count} alertas
            </p>
          </div>
        </div>
      )}

      <div className="px-6 py-3 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 bg-white">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition ${
              activeTab === 'dashboard' ? 'bg-emerald-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <BarChart3 className="w-4 h-4"/>
            1. Dashboard & Gráficos
          </button>
          <button
            onClick={() => setActiveTab('shift')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
              activeTab === 'shift' ? 'bg-emerald-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            2. Fechamento de Plantão (SD/SN)
          </button>
          <button
            onClick={() => setActiveTab('matrix')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
              activeTab === 'matrix' ? 'bg-emerald-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            3. Mapa Mensal (Dias 1 a 31)
          </button>
          <button
            onClick={() => setActiveTab('audit')}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition ${
              activeTab === 'audit' ? 'bg-amber-600 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            4. Auditoria de Divergências ({mapData?.summary?.discrepancies_count || 0})
          </button>
          {authUser?.role === 'Admin' && (
            <button
              onClick={() => {
                setActiveTab('settings');
                setSettingsMsg(null);
              }}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-medium transition ${
                activeTab === 'settings' ? 'bg-slate-800 text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Settings className="w-4 h-4"/>
              5. Configurações & Acessos
            </button>
          )}
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5"/>
            <input
              type="text"
              placeholder="Buscar medicamento..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          {activeTab !== 'settings' && activeTab !== 'dashboard' && (
            <label className="flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyMoved}
                onChange={(e) => setOnlyMoved(e.target.checked)}
                className="accent-emerald-600"
              />
              Apenas itens movimentados
            </label>
          )}
        </div>
      </div>

      <main className="p-6 flex-1 overflow-auto">
        {loading ? (
          <div className="flex items-center justify-center py-20 text-slate-500 gap-2">
            <RefreshCw className="w-5 h-5 animate-spin"/> Carregando dados...
          </div>
        ) : activeTab === 'dashboard' ? (
          /* ABA 1: DASHBOARD ANALÍTICO & GRÁFICOS */
          <div className="space-y-6">
            {/* Gráfico 1: Evolução Diária (Dispensado vs Usado) */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-emerald-600"/>
                    Evolução Diária no Mês • Dispensado (SD+SN) vs Consumo Real Auditado
                  </h2>
                  <p className="text-xs text-slate-500">
                    Clique em qualquer barra de dia para abrir diretamente o Fechamento de Plantão daquele dia
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs font-medium">
                  <span className="flex items-center gap-1.5 text-sky-700">
                    <span className="w-3 h-3 rounded-sm bg-sky-500 inline-block"/> Total Dispensado
                  </span>
                  <span className="flex items-center gap-1.5 text-emerald-700">
                    <span className="w-3 h-3 rounded-sm bg-emerald-500 inline-block"/> Total Usado (Auditado)
                  </span>
                </div>
              </div>

              <div className="h-56 flex items-end gap-1.5 pt-6 pb-2 px-2 border-b border-slate-200 overflow-x-auto">
                {Array.from({ length: dashboardAnalytics.nDays }, (_, i) => i + 1).map((d) => {
                  const disp = dailyTotals[d]?.dispensed || 0;
                  const used = dailyTotals[d]?.used || 0;
                  const hDisp = Math.round((disp / dashboardAnalytics.maxDailyVal) * 160);
                  const hUsed = Math.round((used / dashboardAnalytics.maxDailyVal) * 160);
                  return (
                    <div
                      key={d}
                      onClick={() => {
                        setSelectedDay(d);
                        setActiveTab('shift');
                      }}
                      title={`Dia ${d}: Dispensado ${disp} un. | Usado ${used} un.`}
                      className="flex-1 min-w-[24px] flex flex-col items-center group cursor-pointer"
                    >
                      <div className="text-[10px] font-bold text-slate-600 opacity-0 group-hover:opacity-100 transition mb-1">
                        {used > 0 || disp > 0 ? `${disp}/${used}` : ''}
                      </div>
                      <div className="w-full flex items-end justify-center gap-0.5 h-40">
                        <div
                          style={{ height: `${Math.max(disp > 0 ? 4 : 1, hDisp)}px` }}
                          className={`w-2.5 rounded-t transition-all ${
                            disp > 0 ? 'bg-sky-500 group-hover:bg-sky-600' : 'bg-slate-200'
                          }`}
                        />
                        <div
                          style={{ height: `${Math.max(used > 0 ? 4 : 1, hUsed)}px` }}
                          className={`w-2.5 rounded-t transition-all ${
                            used > 0 ? 'bg-emerald-500 group-hover:bg-emerald-600' : 'bg-slate-200'
                          }`}
                        />
                      </div>
                      <span className="text-[10px] font-semibold text-slate-500 mt-1.5 group-hover:text-emerald-700">
                        {d}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Linha 2 de Gráficos: Top 10 Medicamentos + Divisão por Turno e Apresentação */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Gráfico 2: Top 10 Medicamentos Mais Consumidos */}
              <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <BarChart3 className="w-4 h-4 text-emerald-600"/>
                      Top 10 Medicamentos Mais Consumidos no Mês
                    </h3>
                    <p className="text-xs text-slate-500">
                      Ranking por consumo real auditado (unidades)
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveTab('shift')}
                    className="text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    Ir para Lançamentos →
                  </button>
                </div>

                {dashboardAnalytics.top10Meds.length === 0 ? (
                  <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl bg-slate-50/60">
                    <Pill className="w-8 h-8 text-slate-400 mx-auto mb-2"/>
                    <p className="text-sm font-semibold text-slate-700">
                      Sistema pronto para uso • Nenhum consumo lançado neste mês
                    </p>
                    <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                      Vá na aba <strong>2. Fechamento de Plantão (SD/SN)</strong> para registrar os plantões ou clique em <strong>Importar Planilha (.xlsx)</strong> no topo.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {dashboardAnalytics.top10Meds.map((m, idx) => {
                      const pct = Math.max(4, Math.round((m.monthly_saas_total / dashboardAnalytics.maxTopMed) * 100));
                      return (
                        <div key={m.medication_id} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-slate-800 truncate max-w-[70%]">
                              {idx + 1}. {m.name}
                              {m.is_high_alert && (
                                <span className="ml-2 px-1.5 py-0.5 text-[10px] bg-rose-100 text-rose-700 font-bold rounded border border-rose-200">
                                  MAV
                                </span>
                              )}
                            </span>
                            <span className="font-bold text-emerald-700">
                              {m.monthly_saas_total.toLocaleString('pt-BR')} un.
                              <span className="text-slate-400 font-normal ml-1.5">
                                (SD: {m.monthly_sd_dispensed} | SN: {m.monthly_sn_dispensed})
                              </span>
                            </span>
                          </div>
                          <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              style={{ width: `${pct}%` }}
                              className={`h-full rounded-full ${
                                m.is_high_alert ? 'bg-rose-500' : 'bg-emerald-500'
                              }`}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Gráfico 3: Comparativo SD vs SN + MAV + Apresentação */}
              <div className="space-y-6">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <PieChart className="w-4 h-4 text-sky-600"/>
                    Proporção de Dispensação por Turno (SD vs SN)
                  </h3>

                  {(() => {
                    const sd = dashboardAnalytics.totalSdDisp;
                    const sn = dashboardAnalytics.totalSnDisp;
                    const tot = sd + sn;
                    const sdPct = tot > 0 ? Math.round((sd / tot) * 100) : 50;
                    const snPct = tot > 0 ? 100 - sdPct : 50;
                    return (
                      <div className="space-y-3">
                        <div className="w-full h-5 rounded-full bg-slate-100 overflow-hidden flex border border-slate-200">
                          <div
                            style={{ width: `${sdPct}%` }}
                            className="bg-sky-500 h-full transition-all"
                            title={`Plantão Diurno (SD): ${sd} un. (${sdPct}%)`}
                          />
                          <div
                            style={{ width: `${snPct}%` }}
                            className="bg-indigo-500 h-full transition-all"
                            title={`Plantão Noturno (SN): ${sn} un. (${snPct}%)`}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3 text-xs">
                          <div className="p-3 rounded-xl bg-sky-50 border border-sky-200">
                            <span className="text-sky-700 font-medium block">Plantão Diurno (SD)</span>
                            <span className="text-lg font-bold text-sky-900">
                              {sd.toLocaleString('pt-BR')} un.
                            </span>
                            <span className="text-[11px] text-sky-600 block">{tot > 0 ? `${sdPct}% do mês` : '0%'}</span>
                          </div>
                          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200">
                            <span className="text-indigo-700 font-medium block">Plantão Noturno (SN)</span>
                            <span className="text-lg font-bold text-indigo-900">
                              {sn.toLocaleString('pt-BR')} un.
                            </span>
                            <span className="text-[11px] text-indigo-600 block">{tot > 0 ? `${snPct}% do mês` : '0%'}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                    <ShieldAlert className="w-4 h-4 text-rose-600"/>
                    Consumo por Apresentação & Alta Vigilância (MAV)
                  </h3>

                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200">
                      <span className="text-rose-700 font-semibold block">Uso MAV (Alta Vigilância)</span>
                      <span className="text-base font-bold text-rose-900">
                        {dashboardAnalytics.mavUsed.toLocaleString('pt-BR')} un.
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200">
                      <span className="text-emerald-700 font-semibold block">Uso Padrão</span>
                      <span className="text-base font-bold text-emerald-900">
                        {dashboardAnalytics.regularUsed.toLocaleString('pt-BR')} un.
                      </span>
                    </div>
                  </div>

                  <div className="divide-y divide-slate-100 pt-1">
                    {dashboardAnalytics.byPres.map(([presName, info]) => (
                      <div key={presName} className="py-2 flex items-center justify-between text-xs">
                        <div>
                          <span className="font-semibold text-slate-800">{presName}</span>
                          <span className="text-slate-400 ml-1.5">({info.count} itens)</span>
                        </div>
                        <div className="text-right">
                          <span className="font-bold text-slate-900">{info.used} usados</span>
                          <span className="text-slate-400 ml-1.5">/ {info.dispensed} disp.</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'shift' ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 overflow-x-auto pb-2">
              <span className="text-xs font-semibold uppercase text-slate-500 mr-2">Dia do Mês:</span>
              {Array.from({ length: mapData?.days_in_month || 31 }, (_, i) => i + 1).map((d) => (
                <button
                  key={d}
                  onClick={() => setSelectedDay(d)}
                  className={`w-8 h-8 rounded-lg text-xs font-bold shrink-0 border transition ${
                    selectedDay === d
                      ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {d}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              <div className="p-3 rounded-xl bg-white border border-slate-200 shadow-sm">
                <span className="text-xs font-medium text-slate-500">Dia {selectedDay} • Dispensado SD</span>
                <p className="text-xl font-bold text-sky-600">{dailyTotals[selectedDay]?.sd ?? 0}</p>
              </div>
              <div className="p-3 rounded-xl bg-white border border-slate-200 shadow-sm">
                <span className="text-xs font-medium text-slate-500">Dia {selectedDay} • Dispensado SN</span>
                <p className="text-xl font-bold text-indigo-600">{dailyTotals[selectedDay]?.sn ?? 0}</p>
              </div>
              <div className="p-3 rounded-xl bg-white border border-slate-200 shadow-sm">
                <span className="text-xs font-medium text-slate-500">Dia {selectedDay} • Total Dispensado</span>
                <p className="text-xl font-bold text-slate-900">{dailyTotals[selectedDay]?.dispensed ?? 0}</p>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 shadow-sm">
                <span className="text-xs font-medium text-emerald-800">Dia {selectedDay} • Total Usado (SaaS)</span>
                <p className="text-xl font-bold text-emerald-600">{dailyTotals[selectedDay]?.used ?? 0}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl px-4 py-2.5 shadow-sm">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-bold text-slate-700">
                  Dia {selectedDay}: <span className="text-sky-700">{savedCountForCurrentDay} salvo(s)</span>
                </span>
                <span className="text-slate-300">|</span>
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block"/>
                  Salvar (não lançado)
                </span>
                <span className="inline-flex items-center gap-1.5 text-amber-800 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block"/>
                  Salvar* (digitado, pendente)
                </span>
                <span className="inline-flex items-center gap-1.5 text-sky-800 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-600 inline-block"/>
                  ✓ Salvo (gravado no banco)
                </span>
              </div>

              {pendingDraftsForCurrentDay.length > 0 && (
                <button
                  type="button"
                  disabled={savingAllDrafts}
                  onClick={handleSaveAllDraftsForDay}
                  className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white px-4 py-1.5 rounded-lg text-xs font-bold shadow-sm transition"
                >
                  <CheckCircle2 className="w-4 h-4"/>
                  {savingAllDrafts
                    ? 'Salvando todas...'
                    : `Salvar Todas as ${pendingDraftsForCurrentDay.length} Linha(s) Alteradas`}
                </button>
              )}
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-100 text-xs uppercase text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="p-3">Medicamento</th>
                    <th className="p-3 text-center">SD Dispensado</th>
                    <th className="p-3 text-center">SD Sobra</th>
                    <th className="p-3 text-center">SN Dispensado</th>
                    <th className="p-3 text-center">SN Sobra</th>
                    <th className="p-3 text-center">Excel Antigo</th>
                    <th className="p-3 text-center">Total Usado (SaaS)</th>
                    <th className="p-3 text-center">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {filteredMedications.map((med) => (
                    <ShiftRow
                      key={med.medication_id}
                      med={med}
                      day={selectedDay}
                      draft={shiftDrafts[getShiftDraftKey(med.medication_id)]}
                      onDraftChange={handleShiftDraftChange}
                      onSave={handleSaveCell}
                      isSaving={savingId === med.medication_id || (savingAllDrafts && Boolean(shiftDrafts[getShiftDraftKey(med.medication_id)]))}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : activeTab === 'matrix' ? (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-slate-100 text-slate-700 sticky top-0 border-b border-slate-300">
                <tr>
                  <th className="p-2 text-left min-w-[240px] border-r border-slate-200">Medicamento</th>
                  <th className="p-2 text-center border-r border-slate-200">Mov.</th>
                  {Array.from({ length: mapData?.days_in_month || 31 }, (_, i) => i + 1).map((d) => (
                    <th key={d} className="p-1.5 text-center min-w-[34px] border-r border-slate-200">{d}</th>
                  ))}
                  <th className="p-2 text-center bg-emerald-100 text-emerald-800 font-bold">TOTAL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredMedications.map((med) => (
                  <React.Fragment key={med.medication_id}>
                    <tr className="bg-white">
                      <td rowSpan={5} className="p-2 font-semibold text-slate-900 border-r border-slate-200 align-top bg-slate-50/60">
                        {med.name}
                        {med.is_high_alert && (
                          <span className="ml-2 px-1.5 py-0.5 text-[10px] bg-rose-100 text-rose-700 font-bold rounded border border-rose-200">
                            MAV
                          </span>
                        )}
                      </td>
                      <td className="p-1 font-medium text-sky-700 border-r border-slate-200 bg-sky-50/40">SD Disp</td>
                      {Array.from({ length: mapData?.days_in_month || 31 }, (_, i) => i + 1).map((d) => (
                        <td key={d} className="p-1 text-center text-slate-800 border-r border-slate-100">
                          {med.days[String(d)]?.sd_dispensed || ''}
                        </td>
                      ))}
                      <td className="p-1 text-center font-medium text-slate-600 bg-slate-50">{med.monthly_sd_dispensed}</td>
                    </tr>
                    <tr className="bg-slate-50/60">
                      <td className="p-1 text-slate-500 border-r border-slate-200">SD Sobra</td>
                      {Array.from({ length: mapData?.days_in_month || 31 }, (_, i) => i + 1).map((d) => (
                        <td key={d} className="p-1 text-center text-slate-500 border-r border-slate-100">
                          {med.days[String(d)]?.sd_leftover ?? ''}
                        </td>
                      ))}
                      <td className="p-1 text-center text-slate-400">-</td>
                    </tr>
                    <tr className="bg-white">
                      <td className="p-1 font-medium text-indigo-700 border-r border-slate-200 bg-indigo-50/40">SN Disp</td>
                      {Array.from({ length: mapData?.days_in_month || 31 }, (_, i) => i + 1).map((d) => (
                        <td key={d} className="p-1 text-center text-slate-800 border-r border-slate-100">
                          {med.days[String(d)]?.sn_dispensed || ''}
                        </td>
                      ))}
                      <td className="p-1 text-center font-medium text-slate-600 bg-slate-50">{med.monthly_sn_dispensed}</td>
                    </tr>
                    <tr className="bg-slate-50/60">
                      <td className="p-1 text-slate-500 border-r border-slate-200">SN Sobra</td>
                      {Array.from({ length: mapData?.days_in_month || 31 }, (_, i) => i + 1).map((d) => (
                        <td key={d} className="p-1 text-center text-slate-500 border-r border-slate-100">
                          {med.days[String(d)]?.sn_leftover ?? ''}
                        </td>
                      ))}
                      <td className="p-1 text-center text-slate-400">-</td>
                    </tr>
                    <tr className="bg-emerald-50 font-bold text-emerald-800 border-b-2 border-slate-300">
                      <td className="p-1 border-r border-slate-200">USADO</td>
                      {Array.from({ length: mapData?.days_in_month || 31 }, (_, i) => i + 1).map((d) => (
                        <td key={d} className="p-1 text-center border-r border-slate-200/70">
                          {med.days[String(d)]?.real_used || 0}
                        </td>
                      ))}
                      <td className="p-1 text-center bg-emerald-100 text-emerald-900">
                        {med.monthly_saas_total}
                      </td>
                    </tr>
                  </React.Fragment>
                ))}
              </tbody>
              <tfoot className="sticky bottom-0 bg-slate-100 font-bold border-t-2 border-slate-300">
                <tr className="text-sky-800 bg-sky-50">
                  <td className="p-2 border-r border-slate-200" colSpan={2}>TOTAL DISPENSADO / DIA</td>
                  {Array.from({ length: mapData?.days_in_month || 31 }, (_, i) => i + 1).map((d) => (
                    <td key={d} className="p-1 text-center border-r border-slate-200">{dailyTotals[d]?.dispensed || 0}</td>
                  ))}
                  <td className="p-1 text-center bg-sky-100">
                    {Object.values(dailyTotals).reduce((a, t) => a + t.dispensed, 0)}
                  </td>
                </tr>
                <tr className="text-emerald-800 bg-emerald-50">
                  <td className="p-2 border-r border-slate-200" colSpan={2}>TOTAL USADO / DIA</td>
                  {Array.from({ length: mapData?.days_in_month || 31 }, (_, i) => i + 1).map((d) => (
                    <td key={d} className="p-1 text-center border-r border-slate-200">{dailyTotals[d]?.used || 0}</td>
                  ))}
                  <td className="p-1 text-center bg-emerald-100">
                    {Object.values(dailyTotals).reduce((a, t) => a + t.used, 0)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : activeTab === 'audit' ? (
          <div className="space-y-3">
            {(!mapData?.discrepancies || mapData.discrepancies.length === 0) ? (
              <div className="p-10 rounded-2xl bg-white border border-slate-200 text-center shadow-sm">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2"/>
                <p className="text-sm font-bold text-slate-800">Nenhuma divergência detectada neste mês</p>
                <p className="text-xs text-slate-500 mt-1">
                  Todos os lançamentos de passagem de plantão SD/SN estão consistentes.
                </p>
              </div>
            ) : (
              mapData.discrepancies.map((disc, idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-xl bg-white border border-amber-300 shadow-sm flex flex-wrap items-center justify-between gap-4"
                >
                  <div>
                    <span className="text-xs font-bold text-amber-700">
                      Dia {disc.day}/{month}/{year} • {disc.medication_name}
                    </span>
                    <p className="text-sm font-medium text-slate-800 mt-1">{disc.reason}</p>
                    <p className="text-xs text-slate-500 mt-1">
                      SD Disp: {disc.sd_dispensed} | SD Sobra: {disc.sd_leftover ?? 'Vazio'} | SN Disp: {disc.sn_dispensed} | SN Sobra: {disc.sn_leftover ?? 'Vazio'}
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <span className="text-xs font-medium text-rose-600 block">Excel: {disc.excel_used}</span>
                      <span className="text-sm font-bold text-emerald-700">SaaS Auditado: {disc.real_used}</span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        ) : authUser?.role !== 'Admin' ? (
          /* BLOQUEIO DE CONFIGURAÇÕES PARA ACESSO CENTRAL (EXIGE LOGIN ADMIN) */
          <div className="max-w-md mx-auto my-8 bg-white border border-slate-200 rounded-2xl p-6 shadow-sm text-center space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 text-slate-700 flex items-center justify-center mx-auto">
              <ShieldCheck className="w-6 h-6"/>
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Área Exclusiva do Administrador
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                O perfil de acesso foi definido na tela de login como <strong>Login Central ({selectedPlantonistaForDay})</strong> e não pode ser alterado durante a sessão.
              </p>
            </div>
          </div>
        ) : (
          /* ABA 5: CONFIGURAÇÕES & ACESSOS */
          <div className="space-y-6 max-w-6xl mx-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-2 rounded-xl border border-slate-200 shadow-sm">
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => { setSettingsSubTab('medications'); setSettingsMsg(null); }}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition ${
                    settingsSubTab === 'medications' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Pill className="w-4 h-4"/>
                  Catálogo de Medicamentos ({allMedications.length})
                </button>
                <button
                  onClick={() => { setSettingsSubTab('users'); setSettingsMsg(null); }}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition ${
                    settingsSubTab === 'users' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Users className="w-4 h-4"/>
                  Acessos e Plantonistas ({usersList.length})
                </button>
                <button
                  onClick={() => { setSettingsSubTab('sector'); setSettingsMsg(null); }}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition ${
                    settingsSubTab === 'sector' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Building2 className="w-4 h-4"/>
                  Unidade & Manutenção de Dados
                </button>
              </div>
            </div>

            {settingsMsg && (
              <div
                className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between ${
                  settingsMsg.type === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                <span>{settingsMsg.text}</span>
                <button onClick={() => setSettingsMsg(null)} className="text-slate-400 hover:text-slate-700">
                  <X className="w-4 h-4"/>
                </button>
              </div>
            )}

            {settingsSubTab === 'medications' && (
              <div className="space-y-6">
                <form
                  onSubmit={handleCreateMedication}
                  className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4"
                >
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                    <Plus className="w-5 h-5 text-emerald-600"/>
                    <h3 className="text-sm font-bold text-slate-900">
                      Cadastrar Novo Medicamento no Mapa
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Nome e Concentração *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: MEROPENEM 1G EV"
                        value={newMedName}
                        onChange={(e) => setNewMedName(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Código (Opcional)
                      </label>
                      <input
                        type="text"
                        placeholder="Auto (ex: MED-115)"
                        value={newMedCode}
                        onChange={(e) => setNewMedCode(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Apresentação
                      </label>
                      <select
                        value={newMedPres}
                        onChange={(e) => setNewMedPres(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                      >
                        <option value="INJETÁVEL / LÍQUIDO">INJETÁVEL / LÍQUIDO</option>
                        <option value="SÓLIDO ORAL">SÓLIDO ORAL</option>
                        <option value="PADRONIZADO">PADRONIZADO</option>
                        <option value="TÓPICO / CREME">TÓPICO / CREME</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Estoque Mín. Alerta
                      </label>
                      <input
                        type="number"
                        value={newMedMinAlert}
                        onChange={(e) => setNewMedMinAlert(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                    <label className="flex items-center gap-2 text-xs font-semibold text-rose-700 cursor-pointer bg-rose-50 border border-rose-200 px-3 py-2 rounded-lg">
                      <input
                        type="checkbox"
                        checked={newMedMav}
                        onChange={(e) => setNewMedMav(e.target.checked)}
                        className="accent-rose-600"
                      />
                      <ShieldAlert className="w-4 h-4"/>
                      Medicamento de Alta Vigilância (MAV)
                    </label>

                    <button
                      type="submit"
                      className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 rounded-lg text-xs font-bold shadow-sm transition"
                    >
                      <Plus className="w-4 h-4"/>
                      Adicionar Medicamento
                    </button>
                  </div>
                </form>

                <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                  <div className="px-5 py-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-xs font-bold uppercase text-slate-600">
                      Itens Cadastrados ({filteredConfigMeds.length})
                    </span>
                    <span className="text-xs text-slate-500">
                      Clique em MAV ou Status para alternar imediatamente
                    </span>
                  </div>
                  <div className="overflow-x-auto max-h-[480px]">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-xs uppercase text-slate-500 sticky top-0 border-b border-slate-200">
                        <tr>
                          <th className="p-3">Código</th>
                          <th className="p-3">Medicamento</th>
                          <th className="p-3">Apresentação</th>
                          <th className="p-3 text-center">Classificação MAV</th>
                          <th className="p-3 text-center">Status no Mapa</th>
                          <th className="p-3 text-center">Excluir</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {filteredConfigMeds.map((m) => (
                          <tr key={m.id || m.name} className="hover:bg-slate-50">
                            <td className="p-3 font-mono text-xs text-slate-500">{m.code}</td>
                            <td className="p-3 font-semibold text-slate-900">{m.name}</td>
                            <td className="p-3 text-xs text-slate-600">{m.presentation}</td>
                            <td className="p-3 text-center">
                              <button
                                onClick={() => handleToggleMedicationField(m, { is_high_alert: !m.is_high_alert })}
                                className={`px-2.5 py-1 rounded-full text-xs font-bold border transition ${
                                  m.is_high_alert
                                    ? 'bg-rose-100 border-rose-300 text-rose-700'
                                    : 'bg-slate-100 border-slate-200 text-slate-500 hover:bg-slate-200'
                                }`}
                              >
                                {m.is_high_alert ? 'MAV Ativo' : 'Padrão'}
                              </button>
                            </td>
                            <td className="p-3 text-center">
                              <button
                                onClick={() => handleToggleMedicationField(m, { active: !m.active })}
                                className={`px-2.5 py-1 rounded-full text-xs font-bold border transition ${
                                  m.active
                                    ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                                    : 'bg-slate-200 border-slate-300 text-slate-600'
                                }`}
                              >
                                {m.active ? 'Ativo' : 'Inativo'}
                              </button>
                            </td>
                            <td className="p-3 text-center">
                              <button
                                type="button"
                                onClick={() => handleDeleteMedication(m)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold transition"
                                title="Excluir medicamento do catálogo"
                              >
                                <Trash2 className="w-3.5 h-3.5"/>
                                Excluir
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {settingsSubTab === 'users' && (
              <div className="space-y-6">
                {/* Painel rápido para Criar / Mudar Senhas do Login Central e Login Administrador */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                    <KeyRound className="w-5 h-5 text-emerald-600"/>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Senhas de Login do Sistema (Central & Administrador)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Defina ou altere aqui a senha de entrada do <strong>Login Central (@central)</strong> e do <strong>Login Administrador (@admin)</strong>
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-emerald-900 flex items-center gap-1.5">
                          🏥 Senha do Login Central (@central)
                        </span>
                        <span className="text-[11px] font-mono bg-white px-2 py-0.5 rounded border border-emerald-200 text-emerald-800">
                          Atual: {usersList.find((u) => u.username === 'central')?.pin_code || centralNewPassword || '1234'}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Nova senha do Central..."
                          value={centralNewPassword}
                          onChange={(e) => setCentralNewPassword(e.target.value)}
                          className="flex-1 bg-white border border-emerald-300 rounded-lg px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                        />
                        <button
                          type="button"
                          onClick={() => handleSavePasswordForUser('central', centralNewPassword, 'Acesso Central (Plantão)', 'Central')}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg text-xs font-bold shadow-sm transition whitespace-nowrap"
                        >
                          Salvar Senha Central
                        </button>
                      </div>
                    </div>

                    <div className="p-4 rounded-xl bg-slate-100 border border-slate-300 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                          🛡️ Senha do Administrador (@admin)
                        </span>
                        <span className="text-[11px] font-mono bg-white px-2 py-0.5 rounded border border-slate-300 text-slate-800">
                          Atual: {usersList.find((u) => u.username === 'admin')?.pin_code || adminNewPassword || '1234'}
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          placeholder="Nova senha do Admin..."
                          value={adminNewPassword}
                          onChange={(e) => setAdminNewPassword(e.target.value)}
                          className="flex-1 bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-700"
                        />
                        <button
                          type="button"
                          onClick={() => handleSavePasswordForUser('admin', adminNewPassword, 'Coordenação de Farmácia', 'Admin')}
                          className="bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded-lg text-xs font-bold shadow-sm transition whitespace-nowrap"
                        >
                          Salvar Senha Admin
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <form
                  onSubmit={handleCreateUser}
                  className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4"
                >
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                    <Users className="w-5 h-5 text-emerald-600"/>
                    <h3 className="text-sm font-bold text-slate-900">
                      Criar Novo Cadastro de Plantonista / Acesso com Senha
                    </h3>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
                    <div className="md:col-span-2">
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Nome Completo *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: Dra. Ana Paula"
                        value={newUserName}
                        onChange={(e) => setNewUserName(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Login / Usuário *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="ana.paula"
                        value={newUserLogin}
                        onChange={(e) => setNewUserLogin(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Perfil de Acesso
                      </label>
                      <select
                        value={newUserRole}
                        onChange={(e) => setNewUserRole(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                      >
                        <option value="Farmacêutico(a)">Farmacêutico(a)</option>
                        <option value="Técnico(a) de Farmácia">Técnico(a) de Farmácia</option>
                        <option value="Admin">Coordenador / Admin</option>
                        <option value="Auditor(a)">Auditor(a)</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Turno & CRF
                      </label>
                      <div className="flex gap-1.5">
                        <select
                          value={newUserShift}
                          onChange={(e) => setNewUserShift(e.target.value)}
                          className="w-1/2 bg-slate-50 border border-slate-300 rounded-lg px-2 py-2 text-xs text-slate-900"
                        >
                          <option value="SD">SD</option>
                          <option value="SN">SN</option>
                          <option value="AMBOS">Ambos</option>
                        </select>
                        <input
                          type="text"
                          placeholder="CRF/Mat."
                          value={newUserCrf}
                          onChange={(e) => setNewUserCrf(e.target.value)}
                          className="w-1/2 bg-slate-50 border border-slate-300 rounded-lg px-2 py-2 text-xs text-slate-900"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 mb-1">
                        Criar Senha / PIN *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: 1234"
                        value={newUserPin}
                        onChange={(e) => setNewUserPin(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm font-mono text-slate-900"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 rounded-lg text-xs font-bold shadow-sm transition"
                    >
                      <Plus className="w-4 h-4"/>
                      Criar Cadastro e Senha
                    </button>
                  </div>
                </form>

                <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-100 text-xs uppercase text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="p-3">Nome</th>
                        <th className="p-3">Login</th>
                        <th className="p-3">Perfil</th>
                        <th className="p-3 text-center">Plantão</th>
                        <th className="p-3 text-center">Senha / PIN</th>
                        <th className="p-3 text-center">Status</th>
                        <th className="p-3 text-center">Ações (Senha / Excluir)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {usersList.map((u) => (
                        <tr key={u.username || u.id} className="hover:bg-slate-50">
                          <td className="p-3 font-semibold text-slate-900">
                            {u.name}
                            {u.crf_or_registration && (
                              <span className="block text-[11px] font-normal text-slate-400">{u.crf_or_registration}</span>
                            )}
                          </td>
                          <td className="p-3 font-mono text-xs text-slate-600">@{u.username}</td>
                          <td className="p-3 text-xs text-slate-700">{u.role}</td>
                          <td className="p-3 text-center">
                            <span className="px-2 py-0.5 rounded bg-sky-100 text-sky-800 text-xs font-bold">
                              {u.shift_default}
                            </span>
                          </td>
                          <td className="p-3 text-center">
                            <span className="font-mono text-xs font-bold bg-slate-100 border border-slate-200 px-2.5 py-1 rounded text-slate-800">
                              {u.pin_code || '1234'}
                            </span>
                          </td>
                          <td className="p-3 text-center">
                            <button
                              type="button"
                              onClick={() => handleToggleUserActive(u)}
                              className={`px-2.5 py-1 rounded-full text-xs font-bold border ${
                                u.active
                                  ? 'bg-emerald-100 border-emerald-300 text-emerald-800'
                                  : 'bg-slate-200 border-slate-300 text-slate-600'
                              }`}
                            >
                              {u.active ? 'Ativo' : 'Bloqueado'}
                            </button>
                          </td>
                          <td className="p-3 text-center">
                            <div className="flex items-center justify-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setPasswordModalUser(u);
                                  setModalNewPassword(u.pin_code || '1234');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold transition"
                                title="Mudar senha deste acesso"
                              >
                                <KeyRound className="w-3.5 h-3.5"/>
                                Mudar Senha
                              </button>
                              {u.username !== 'admin' && u.username !== 'central' && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteUser(u)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold transition"
                                  title="Excluir cadastro"
                                >
                                  <Trash2 className="w-3.5 h-3.5"/>
                                  Excluir
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {settingsSubTab === 'sector' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <form
                  onSubmit={handleSaveSector}
                  className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-4"
                >
                  <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                    <Building2 className="w-5 h-5 text-emerald-600"/>
                    <h3 className="text-sm font-bold text-slate-900">
                      Identificação da Unidade / Farmácia
                    </h3>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Nome da Unidade Hospitalar / Setor
                    </label>
                    <input
                      type="text"
                      required
                      value={sectorInfo.name}
                      onChange={(e) => setSectorInfo({ ...sectorInfo, name: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-600 mb-1">
                      Código Identificador do Setor
                    </label>
                    <input
                      type="text"
                      required
                      value={sectorInfo.code}
                      onChange={(e) => setSectorInfo({ ...sectorInfo, code: e.target.value })}
                      className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm text-slate-900 font-mono"
                    />
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="submit"
                      className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2 rounded-lg text-xs font-bold shadow-sm transition"
                    >
                      Salvar Configurações da Unidade
                    </button>
                  </div>
                </form>

                <div className="bg-white border border-rose-200 rounded-2xl p-6 shadow-sm space-y-4">
                  <div className="flex items-center gap-2 border-b border-rose-100 pb-3">
                    <AlertTriangle className="w-5 h-5 text-rose-600"/>
                    <h3 className="text-sm font-bold text-slate-900">
                      Limpeza de Lançamentos (Zerar Dados)
                    </h3>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Use os botões abaixo caso queira limpar lançamentos de teste ou reiniciar a contagem de um mês mantendo todos os medicamentos e usuários cadastrados intactos.
                  </p>
                  <div className="flex flex-wrap gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => handleClearLogs(true)}
                      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold transition"
                    >
                      <RotateCcw className="w-4 h-4"/>
                      Zerar Mês Selecionado ({MONTHS_LIST.find((m) => m.value === month)?.label}/{year})
                    </button>
                    <button
                      type="button"
                      onClick={() => handleClearLogs(false)}
                      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition shadow-sm"
                    >
                      <Trash2 className="w-4 h-4"/>
                      Zerar Todos os Lançamentos
                    </button>
                  </div>
                </div>

                <div className="md:col-span-2 bg-white border border-emerald-200 rounded-2xl p-6 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <div className="flex items-center gap-2">
                      <Database className="w-5 h-5 text-emerald-600"/>
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          Banco de Dados Central na Nuvem (Neon PostgreSQL) & Backup
                        </h3>
                        <p className="text-xs text-slate-500">
                          Compartilhamento em tempo real entre todos os computadores da farmácia
                        </p>
                      </div>
                    </div>
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-bold border ${
                        cloudStatus.isPersistentDb
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                          : 'bg-amber-50 border-amber-300 text-amber-800'
                      }`}
                    >
                      {cloudStatus.isPersistentDb
                        ? 'Conectado: PostgreSQL Neon'
                        : `Modo Atual: ${cloudStatus.storageMode}`}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-slate-500">Medicamentos no Banco</span>
                      <p className="text-lg font-bold text-slate-900 mt-0.5">{cloudStatus.medicationsCount}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-slate-500">Lançamentos Salvos (Total)</span>
                      <p className="text-lg font-bold text-emerald-700 mt-0.5">{cloudStatus.logsCount}</p>
                    </div>
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-slate-500">Acessos / Plantonistas</span>
                      <p className="text-lg font-bold text-slate-900 mt-0.5">{cloudStatus.usersCount}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      disabled={backupLoading}
                      onClick={handleDownloadCloudBackup}
                      className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-sm transition"
                    >
                      <Download className="w-4 h-4"/>
                      {backupLoading ? 'Processando...' : 'Exportar Backup Completo (.json)'}
                    </button>

                    <label className="flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs font-bold cursor-pointer transition">
                      <Upload className="w-4 h-4"/>
                      Restaurar / Mesclar Backup (.json)
                      <input
                        type="file"
                        accept=".json"
                        onChange={handleImportJsonBackup}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function ShiftRow({ med, day, draft, onDraftChange, onSave, isSaving }) {
  const savedDayData = med.days[String(day)] || null;
  const hasSavedRecord = Boolean(savedDayData);
  const isDirty = Boolean(draft);

  const sdDisp = isDirty ? draft.sd_dispensed : (savedDayData?.sd_dispensed ?? 0);
  const sdLeft = isDirty ? draft.sd_leftover : (savedDayData?.sd_leftover ?? '');
  const snDisp = isDirty ? draft.sn_dispensed : (savedDayData?.sn_dispensed ?? 0);
  const snLeft = isDirty ? draft.sn_leftover : (savedDayData?.sn_leftover ?? '');

  const previewCalc = isDirty
    ? computeShiftMetricsClient(savedDayData?.sd_initial ?? 0, sdDisp, sdLeft, snDisp, snLeft)
    : null;

  const displayExcel = isDirty ? previewCalc.excel_formula_used : (savedDayData?.excel_used ?? 0);
  const displayReal = isDirty ? previewCalc.real_total_used : (savedDayData?.real_used ?? 0);

  const rowBg = isDirty
    ? 'bg-amber-50/70 hover:bg-amber-50'
    : hasSavedRecord
    ? 'bg-sky-50/40 hover:bg-sky-50/70'
    : 'hover:bg-slate-50';

  const inputBorder = isDirty
    ? 'border-amber-400 bg-white'
    : hasSavedRecord
    ? 'border-sky-300 bg-white'
    : 'border-slate-300 bg-white';

  return (
    <tr className={`transition-colors ${rowBg}`}>
      <td className="p-3 font-medium text-slate-900">
        {med.name}
        {med.is_high_alert && (
          <span className="ml-2 px-1.5 py-0.5 text-[10px] bg-rose-100 text-rose-700 font-bold rounded border border-rose-200">MAV</span>
        )}
      </td>
      <td className="p-2 text-center">
        <input
          type="number"
          value={sdDisp}
          onChange={(e) => onDraftChange(med.medication_id, 'sd_dispensed', e.target.value, savedDayData)}
          className={`w-20 border rounded px-2 py-1 text-center text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 ${inputBorder}`}
        />
      </td>
      <td className="p-2 text-center">
        <input
          type="number"
          placeholder="-"
          value={sdLeft}
          onChange={(e) => onDraftChange(med.medication_id, 'sd_leftover', e.target.value, savedDayData)}
          className={`w-20 border rounded px-2 py-1 text-center text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 ${inputBorder}`}
        />
      </td>
      <td className="p-2 text-center">
        <input
          type="number"
          value={snDisp}
          onChange={(e) => onDraftChange(med.medication_id, 'sn_dispensed', e.target.value, savedDayData)}
          className={`w-20 border rounded px-2 py-1 text-center text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 ${inputBorder}`}
        />
      </td>
      <td className="p-2 text-center">
        <input
          type="number"
          placeholder="-"
          value={snLeft}
          onChange={(e) => onDraftChange(med.medication_id, 'sn_leftover', e.target.value, savedDayData)}
          className={`w-20 border rounded px-2 py-1 text-center text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500 ${inputBorder}`}
        />
      </td>
      <td className="p-3 text-center text-slate-500">{displayExcel}</td>
      <td className={`p-3 text-center font-bold ${isDirty ? 'text-amber-700 italic' : 'text-emerald-700'}`}>
        {displayReal}
      </td>
      <td className="p-2 text-center">
        <button
          type="button"
          onClick={() =>
            onSave(med.medication_id, {
              sd_dispensed: sdDisp,
              sd_leftover: sdLeft,
              sn_dispensed: snDisp,
              sn_leftover: snLeft,
            })
          }
          disabled={isSaving}
          className={`inline-flex items-center justify-center gap-1 min-w-[84px] px-3 py-1 rounded text-xs font-bold shadow-sm transition ${
            isSaving
              ? 'bg-slate-400 text-white cursor-wait'
              : isDirty
              ? 'bg-amber-500 hover:bg-amber-600 text-white ring-2 ring-amber-200'
              : hasSavedRecord
              ? 'bg-sky-600 hover:bg-sky-700 text-white'
              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
          }`}
        >
          {isSaving ? (
            'Salvando...'
          ) : isDirty ? (
            'Salvar*'
          ) : hasSavedRecord ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5"/>
              Salvo
            </>
          ) : (
            'Salvar'
          )}
        </button>
      </td>
    </tr>
  );
}
