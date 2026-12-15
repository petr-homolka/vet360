import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  applyCzechTypography,
  DEFAULT_PRACTICE_SETTINGS,
  resolveActiveVatRate,
  type AuditLog,
  type Location,
  type ModuleId,
  type Practice,
  type PracticeModuleFlags,
  type PracticeSettings,
  type User,
} from '@vet360/shared-domain';
import {
  ACCENT_PRESETS,
  Badge,
  Button,
  Card,
  computeContrastRatio,
  createApiClient,
  DataTable,
  DEFAULT_APPEARANCE,
  Field,
  Input,
  loadAppearancePreferences,
  saveAppearancePreferences,
  Select,
  SlideoutDrawer,
  Switch,
  Textarea,
  UnderlineTabs,
  type UiAppearancePreferences,
  type UiContrast,
  type UiDensity,
} from '@vet360/ui';
import { ActivityReportPanel } from './ActivityReportPanel.js';

function formatDateTimeCz(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('cs-CZ', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

type SettingsSection =
  | 'profile'
  | 'preferences'
  | 'locations'
  | 'users'
  | 'billing'
  | 'clinic_workflow'
  | 'modules'
  | 'ai_control'
  | 'smtp_api'
  | 'security';

const VAT_CATEGORY_LABELS: Record<string, string> = {
  standard: 'Základní sazba',
  reduced: 'Snížená sazba',
  zero: 'Osvobozeno / 0 %',
};

interface ApiKeyRow {
  id: string;
  name: string;
  keyPrefix: string;
  status: string;
  createdBy: string;
  createdAt: string;
  lastUsedAt?: string;
}

interface SessionRow {
  tokenPrefix: string;
  deviceLabel: string;
  createdAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

interface GeminiKeyStatus {
  configured: boolean;
  source: 'practice' | 'server' | 'none';
  maskedKey: string | null;
}

interface SmtpStatus {
  configured: boolean;
  hasPassword: boolean;
  host: string;
  port: number;
  encryption: string;
  fromEmail: string;
}

interface SettingsPayload {
  practice?: Practice;
  user?: User;
  settings: PracticeSettings;
  geminiKeyStatus?: GeminiKeyStatus;
  smtpStatus?: SmtpStatus;
  modules: PracticeModuleFlags;
  locations: Location[];
  users: User[];
  sessions: SessionRow[];
  apiKeys: ApiKeyRow[];
  auditLogs: AuditLog[];
}

const ROLE_LABELS: Record<string, string> = {
  superadmin: 'Superadmin',
  practice_admin: 'Správce systému',
  vet_doctor: 'Veterinární lékař',
  vet_admin: 'Veterinární lékař + správce',
  assistant: 'Veterinární sestra / asistent',
  accountant_readonly: 'Účetní (pouze čtení)',
  client_portal: 'Klientský portál',
};

const LOCATION_TYPE_LABELS: Record<string, string> = {
  clinic: 'Kamenná ordinace',
  mobile_van: 'Mobilní ordinace',
  home_base: 'Zázemí / sklad',
};

const ACTION_LABELS: Record<string, string> = {
  UPDATE_PROFILE: 'Úprava profilu',
  UPDATE_SETTINGS: 'Úprava předvoleb',
  CHANGE_PASSWORD: 'Změna hesla',
  CREATE_API_KEY: 'Nový API klíč',
  REVOKE_API_KEY: 'Zrušení API klíče',
  CREATE_USER: 'Nový člen týmu',
  CREATE_LOCATION: 'Nová provozovna',
  UPDATE_MODULES: 'Moduly praxe',
  REVOKE_ALL_SESSIONS: 'Odhlášení relací',
  EXPORT_PRACTICE_BACKUP: 'Export zálohy',
  UPDATE_CLIENT: 'Úprava klienta',
  UPDATE_PATIENT: 'Úprava pacienta',
};

export const SettingsPage: React.FC<{
  api: ReturnType<typeof createApiClient>;
  user: User;
  practice: Practice | null;
  modules: PracticeModuleFlags;
  moduleDescriptions: Record<ModuleId, { name: string; desc: string }>;
  onToggleModule: (id: ModuleId) => Promise<void>;
  onDownloadBackup: (kind: 'json' | 'html') => Promise<void>;
  onLogout: () => Promise<void>;
  onProfileUpdated: (nextUser: User, nextPractice: Practice | null) => void;
}> = ({
  api,
  user,
  practice,
  modules,
  moduleDescriptions,
  onToggleModule,
  onDownloadBackup,
  onLogout,
  onProfileUpdated,
}) => {
  const [section, setSection] = useState<SettingsSection>('profile');
  const [profileTab, setProfileTab] = useState<'info' | 'password' | 'legal'>('info');
  const [prefTab, setPrefTab] = useState<'appearance' | 'locale' | 'notifications'>('appearance');
  const [appearance, setAppearance] = useState<UiAppearancePreferences>(() =>
    loadAppearancePreferences()
  );

  const updateAppearance = (patch: Partial<UiAppearancePreferences>) => {
    setAppearance((prev) => {
      const next = { ...prev, ...patch };
      saveAppearancePreferences(next);
      return next;
    });
  };
  const [billingTab, setBillingTab] = useState<'bank' | 'vat'>('bank');
  const [workflowTab, setWorkflowTab] = useState<'stages' | 'fields' | 'consents'>('stages');
  const [smtpTab, setSmtpTab] = useState<'smtp' | 'keys' | 'uskvbl'>('smtp');
  const [securityTab, setSecurityTab] = useState<'activity' | 'sessions' | 'audit' | 'backup'>('activity');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Loaded data
  const [settings, setSettings] = useState<PracticeSettings>(DEFAULT_PRACTICE_SETTINGS);
  const [locations, setLocations] = useState<Location[]>([]);
  const [teamUsers, setTeamUsers] = useState<User[]>([]);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKeyRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  // Profile form state
  const [userFullName, setUserFullName] = useState(user.fullName);
  const [userEmail, setUserEmail] = useState(user.email);
  const [practiceName, setPracticeName] = useState(practice?.name ?? '');
  const [practicePhone, setPracticePhone] = useState(practice?.phone ?? '');
  const [practiceEmail, setPracticeEmail] = useState(practice?.email ?? '');
  const [practiceWebsite, setPracticeWebsite] = useState(practice?.website ?? '');
  const [practiceIco, setPracticeIco] = useState(practice?.ico ?? '');
  const [practiceDic, setPracticeDic] = useState(practice?.dic ?? '');
  const [practiceStreet, setPracticeStreet] = useState(practice?.street ?? '');
  const [practiceZip, setPracticeZip] = useState(practice?.zip ?? '');
  const [practiceCity, setPracticeCity] = useState(practice?.city ?? '');
  const [practiceCountry, setPracticeCountry] = useState(practice?.country ?? 'Česká republika');
  const [practiceIban, setPracticeIban] = useState(practice?.iban ?? '');
  const [practiceVatPayer, setPracticeVatPayer] = useState(Boolean(practice?.isVatPayer ?? true));

  // Password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Drawers & inline creation state
  const [keyDrawerOpen, setKeyDrawerOpen] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [createdSecretKey, setCreatedSecretKey] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [keySearch, setKeySearch] = useState('');
  const [auditSearch, setAuditSearch] = useState('');

  const [userDrawerOpen, setUserDrawerOpen] = useState(false);
  const [resetPwdUser, setResetPwdUser] = useState<User | null>(null);
  const [resetPwdValue, setResetPwdValue] = useState('');
  const [resetPwdCopied, setResetPwdCopied] = useState(false);

  // BYOK Google Gemini API key state
  const [geminiKeyStatus, setGeminiKeyStatus] = useState<GeminiKeyStatus>({
    configured: false,
    source: 'none',
    maskedKey: null,
  });
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [geminiTesting, setGeminiTesting] = useState(false);
  const [geminiTestResult, setGeminiTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Live SMTP configuration state
  const [smtpStatus, setSmtpStatus] = useState<SmtpStatus>({
    configured: false,
    hasPassword: false,
    host: '',
    port: 465,
    encryption: 'ssl',
    fromEmail: '',
  });
  const [smtpPasswordInput, setSmtpPasswordInput] = useState('');
  const [smtpTestEmail, setSmtpTestEmail] = useState(user.email);
  const [smtpTesting, setSmtpTesting] = useState(false);
  const [smtpTestResult, setSmtpTestResult] = useState<{ ok: boolean; text: string } | null>(null);

  const handleSaveSmtp = async (clearPassword = false) => {
    setSaving(true);
    setErrorMsg(null);
    setSmtpTestResult(null);
    try {
      const res = await api.post<{ ok: boolean; settings: PracticeSettings; smtpStatus: SmtpStatus }>(
        '/api/v1/settings/smtp',
        {
          smtpHost: settings.smtpHost,
          smtpPort: settings.smtpPort,
          smtpEncryption: settings.smtpEncryption ?? 'ssl',
          smtpLogin: settings.smtpLogin,
          smtpFromName: settings.smtpFromName,
          smtpFromEmail: settings.smtpFromEmail ?? '',
          smtpPassword: clearPassword ? undefined : smtpPasswordInput || undefined,
          clearPassword,
        }
      );
      if (res.settings) setSettings(res.settings);
      if (res.smtpStatus) setSmtpStatus(res.smtpStatus);
      setSmtpPasswordInput('');
      showSuccess(
        clearPassword ? 'Uložené SMTP heslo bylo odstraněno.' : 'SMTP nastavení bylo bezpečně uloženo.'
      );
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Uložení SMTP nastavení selhalo.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestSmtp = async () => {
    setSmtpTesting(true);
    setSmtpTestResult(null);
    try {
      const res = await api.post<{ ok: boolean; message?: string; error?: string }>(
        '/api/v1/settings/smtp/test',
        {
          toEmail: smtpTestEmail.trim() || user.email,
          smtpHost: settings.smtpHost,
          smtpPort: settings.smtpPort,
          smtpEncryption: settings.smtpEncryption ?? 'ssl',
          smtpLogin: settings.smtpLogin,
          smtpFromName: settings.smtpFromName,
          smtpFromEmail: settings.smtpFromEmail ?? '',
          smtpPassword: smtpPasswordInput || undefined,
        }
      );
      if (res.ok) {
        setSmtpTestResult({
          ok: true,
          text: res.message ?? 'Testovací e-mail byl úspěšně odeslán.',
        });
      } else {
        setSmtpTestResult({
          ok: false,
          text: res.error ?? 'Odeslání testovacího e-mailu se nezdařilo.',
        });
      }
    } catch (err: any) {
      setSmtpTestResult({
        ok: false,
        text: err?.message ?? 'Odeslání testovacího e-mailu selhalo.',
      });
    } finally {
      setSmtpTesting(false);
    }
  };

  const handleSaveGeminiKey = async (apiKeyToSave: string) => {
    setSaving(true);
    setErrorMsg(null);
    setGeminiTestResult(null);
    try {
      const res = await api.post<{ ok: boolean; geminiKeyStatus: GeminiKeyStatus }>(
        '/api/v1/settings/gemini-key',
        { apiKey: apiKeyToSave }
      );
      setGeminiKeyStatus(res.geminiKeyStatus);
      setGeminiKeyInput('');
      showSuccess(
        apiKeyToSave
          ? 'Vlastní Google Gemini API klíč byl bezpečně uložen.'
          : 'Vlastní Google Gemini API klíč byl odstraněn.'
      );
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Uložení Google Gemini API klíče selhalo.');
    } finally {
      setSaving(false);
    }
  };

  const handleTestGeminiKey = async () => {
    setGeminiTesting(true);
    setGeminiTestResult(null);
    try {
      const res = await api.post<{ ok: boolean; message?: string; error?: string }>(
        '/api/v1/settings/gemini-key/test',
        { apiKey: geminiKeyInput.trim() || undefined }
      );
      if (res.ok) {
        setGeminiTestResult({
          ok: true,
          text: res.message ?? 'Připojení k Google Gemini 2.5 Flash funguje.',
        });
      } else {
        setGeminiTestResult({
          ok: false,
          text: res.error ?? 'Test připojení selhal.',
        });
      }
    } catch (err: any) {
      setGeminiTestResult({
        ok: false,
        text: err?.message ?? 'Test připojení k Google Gemini selhal.',
      });
    } finally {
      setGeminiTesting(false);
    }
  };

  const generateStrongPassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';
    let out = '';
    for (let i = 0; i < 12; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    setResetPwdValue(out);
    setResetPwdCopied(false);
  };

  const handleAdminResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPwdUser) return;
    if (resetPwdValue.length < 8) {
      setErrorMsg('Nové heslo musí mít alespoň 8 znaků.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await api.post(`/api/v1/settings/users/${resetPwdUser.id}/reset-password`, {
        newPassword: resetPwdValue,
      });
      showSuccess(`Nové heslo pro ${resetPwdUser.fullName} bylo nastaveno.`);
      setResetPwdUser(null);
      setResetPwdValue('');
      setResetPwdCopied(false);
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Nastavení nového hesla selhalo.');
    } finally {
      setSaving(false);
    }
  };
  const [newUserFullName, setNewUserFullName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserRole, setNewUserRole] = useState<
    'practice_admin' | 'vet_doctor' | 'vet_admin' | 'assistant' | 'accountant_readonly'
  >('vet_doctor');
  const [newUserPassword, setNewUserPassword] = useState('');

  const [locDrawerOpen, setLocDrawerOpen] = useState(false);
  const [editingLocId, setEditingLocId] = useState<string | null>(null);
  const [newLocName, setNewLocName] = useState('');
  const [newLocType, setNewLocType] = useState<string>('clinic');
  const [newLocAddress, setNewLocAddress] = useState('');

  // Time-versioned VAT rate change / creation drawer
  const [vatDrawerOpen, setVatDrawerOpen] = useState(false);
  const [vatDrawerMode, setVatDrawerMode] = useState<'change' | 'add'>('change');
  const [vatCategory, setVatCategory] = useState<string>('standard');
  const [newVatRate, setNewVatRate] = useState('21');
  const [newVatValidFrom, setNewVatValidFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [newVatLabel, setNewVatLabel] = useState('');

  // Custom field & stage builders
  const [newAttrLabel, setNewAttrLabel] = useState('');
  const [newAttrEntity, setNewAttrEntity] = useState<'patient' | 'client' | 'visit'>('patient');
  const [newAttrType, setNewAttrType] = useState<'text' | 'number' | 'date' | 'boolean'>('text');

  const [newStageLabel, setNewStageLabel] = useState('');
  const [consentDrawerOpen, setConsentDrawerOpen] = useState(false);
  const [editingConsentId, setEditingConsentId] = useState<string | null>(null);
  const [consentName, setConsentName] = useState('');
  const [consentRequired, setConsentRequired] = useState(false);
  const [consentVersion, setConsentVersion] = useState('1.0');
  const [consentRetentionYears, setConsentRetentionYears] = useState('5');
  const [consentText, setConsentText] = useState('');

  const openConsentDrawer = (
    existing?: PracticeSettings['consentGroups'][number]
  ) => {
    if (existing) {
      const defaultMatch = DEFAULT_PRACTICE_SETTINGS.consentGroups.find(
        (d) => d.id === existing.id
      );
      setEditingConsentId(existing.id);
      setConsentName(existing.name);
      setConsentRequired(Boolean(existing.required));
      setConsentVersion(existing.version ?? defaultMatch?.version ?? '1.0');
      setConsentRetentionYears(
        String(existing.retentionYears ?? defaultMatch?.retentionYears ?? 5)
      );
      setConsentText(existing.text ?? defaultMatch?.text ?? '');
    } else {
      setEditingConsentId(null);
      setConsentName('');
      setConsentRequired(false);
      setConsentVersion('1.0');
      setConsentRetentionYears('5');
      setConsentText('');
    }
    setConsentDrawerOpen(true);
  };

  const handleSaveConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consentName.trim()) {
      setErrorMsg('Zadejte název souhlasu.');
      return;
    }
    const yearsNum = Math.max(0, Math.min(50, Number(consentRetentionYears) || 5));
    const entry = {
      id: editingConsentId ?? `gdpr_${Date.now()}`,
      name: consentName.trim(),
      required: consentRequired,
      version: consentVersion.trim() || '1.0',
      retentionYears: yearsNum,
      text: consentText.trim(),
      updatedAt: new Date().toISOString(),
    };
    const next = editingConsentId
      ? settings.consentGroups.map((g) => (g.id === editingConsentId ? entry : g))
      : [...settings.consentGroups, entry];
    await handleSavePreferences(
      { consentGroups: next },
      editingConsentId ? 'GDPR souhlas byl aktualizován.' : 'Nový GDPR souhlas byl přidán.'
    );
    setConsentDrawerOpen(false);
  };

  const showSuccess = (msg: string) => {
    setErrorMsg(null);
    setBannerMsg(msg);
    setTimeout(() => {
      setBannerMsg((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get<SettingsPayload>('/api/v1/settings');
      setSettings(res.settings);
      if (res.geminiKeyStatus) setGeminiKeyStatus(res.geminiKeyStatus);
      if (res.smtpStatus) setSmtpStatus(res.smtpStatus);
      setLocations(res.locations);
      setTeamUsers(res.users);
      setSessions(res.sessions);
      setApiKeys(res.apiKeys);
      setAuditLogs(res.auditLogs);
      if (res.user) {
        setUserFullName(res.user.fullName);
        setUserEmail(res.user.email);
      }
      if (res.practice) {
        setPracticeName(res.practice.name);
        setPracticePhone(res.practice.phone ?? '');
        setPracticeEmail(res.practice.email ?? '');
        setPracticeWebsite(res.practice.website ?? '');
        setPracticeIco(res.practice.ico ?? '');
        setPracticeDic(res.practice.dic ?? '');
        setPracticeStreet(res.practice.street ?? '');
        setPracticeZip(res.practice.zip ?? '');
        setPracticeCity(res.practice.city ?? '');
        setPracticeCountry(res.practice.country ?? 'Česká republika');
        setPracticeIban(res.practice.iban ?? '');
        setPracticeVatPayer(res.practice.isVatPayer);
      }
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Nepodařilo se načíst nastavení.');
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  const navigateSection = (next: SettingsSection) => {
    setSection(next);
    setErrorMsg(null);
    setBannerMsg(null);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      const profRes = await api.patch<{ user: User; practice: Practice }>(
        '/api/v1/settings/profile',
        {
          fullName: userFullName,
          email: userEmail,
          practice: {
            name: practiceName,
            phone: practicePhone,
            email: practiceEmail,
            website: practiceWebsite,
            ico: practiceIco,
            dic: practiceDic,
            street: practiceStreet,
            zip: practiceZip,
            city: practiceCity,
            country: practiceCountry,
            iban: practiceIban,
            isVatPayer: practiceVatPayer,
          },
        }
      );
      await api.patch<{ settings: PracticeSettings }>('/api/v1/settings/preferences', {
        marketingUpdates: settings.marketingUpdates,
        communicationChannels: settings.communicationChannels,
        invoiceDueDays: settings.invoiceDueDays,
      });
      onProfileUpdated(profRes.user, profRes.practice ?? null);
      showSuccess('Profil a údaje praxe byly úspěšně uloženy.');
      await loadSettings();
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Uložení profilu selhalo.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleVatPayer = async (next: boolean) => {
    if (!isAdmin) return;
    setPracticeVatPayer(next);
    setSaving(true);
    setErrorMsg(null);
    try {
      const profRes = await api.patch<{ user: User; practice: Practice }>(
        '/api/v1/settings/profile',
        {
          fullName: userFullName,
          email: userEmail,
          practice: {
            name: practiceName,
            phone: practicePhone,
            email: practiceEmail,
            website: practiceWebsite,
            ico: practiceIco,
            dic: practiceDic,
            street: practiceStreet,
            zip: practiceZip,
            city: practiceCity,
            country: practiceCountry,
            iban: practiceIban,
            isVatPayer: next,
          },
        }
      );
      onProfileUpdated(profRes.user, profRes.practice ?? null);
      showSuccess(next ? 'Praxe byla nastavena jako plátce DPH.' : 'Praxe byla nastavena jako neplátce DPH.');
    } catch (err: any) {
      setPracticeVatPayer(!next);
      setErrorMsg(err?.message ?? 'Uložení stavu plátce DPH selhalo.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBilling = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      const profRes = await api.patch<{ user: User; practice: Practice }>(
        '/api/v1/settings/profile',
        {
          fullName: userFullName,
          email: userEmail,
          practice: {
            name: practiceName,
            phone: practicePhone,
            email: practiceEmail,
            website: practiceWebsite,
            ico: practiceIco,
            dic: practiceDic,
            street: practiceStreet,
            zip: practiceZip,
            city: practiceCity,
            country: practiceCountry,
            iban: practiceIban,
            isVatPayer: practiceVatPayer,
          },
        }
      );
      const prefRes = await api.patch<{ settings: PracticeSettings }>(
        '/api/v1/settings/preferences',
        {
          invoiceDueDays: settings.invoiceDueDays,
          currency: settings.currency,
          emailInvoices: settings.emailInvoices,
        }
      );
      setSettings(prefRes.settings);
      onProfileUpdated(profRes.user, profRes.practice ?? null);
      showSuccess('Fakturační a bankovní nastavení bylo uloženo.');
      await loadSettings();
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Uložení fakturačního nastavení selhalo.');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePreferences = async (patch: Partial<PracticeSettings>, msg = 'Nastavení bylo uloženo.') => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await api.patch<{ settings: PracticeSettings }>(
        '/api/v1/settings/preferences',
        patch
      );
      setSettings(res.settings);
      showSuccess(msg);
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Uložení nastavení selhalo.');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setErrorMsg('Nové heslo a jeho potvrzení se neshodují.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await api.post('/api/v1/auth/change-password', {
        currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showSuccess('Heslo bylo úspěšně změněno.');
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Změna hesla selhala.');
    } finally {
      setSaving(false);
    }
  };

  const handleCreateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await api.post<{ apiKey: ApiKeyRow; secretValue: string }>(
        '/api/v1/settings/api-keys',
        { name: newKeyName.trim() }
      );
      setCreatedSecretKey(res.secretValue);
      setCopiedSecret(false);
      setNewKeyName('');
      setKeyDrawerOpen(false);
      setSection('smtp_api');
      setSmtpTab('keys');
      showSuccess('Nový API klíč byl vygenerován.');
      await loadSettings();
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Vytvoření API klíče selhalo.');
    } finally {
      setSaving(false);
    }
  };

  const handleRevokeApiKey = async (id: string) => {
    setErrorMsg(null);
    try {
      await api.del(`/api/v1/settings/api-keys/${id}`);
      showSuccess('API klíč byl zneplatněn.');
      await loadSettings();
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Zrušení klíče selhalo.');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      await api.post('/api/v1/settings/users', {
        fullName: newUserFullName,
        email: newUserEmail,
        role: newUserRole,
        password: newUserPassword,
      });
      setNewUserFullName('');
      setNewUserEmail('');
      setNewUserPassword('');
      setUserDrawerOpen(false);
      showSuccess('Člen týmu byl přidán.');
      await loadSettings();
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Přidání uživatele selhalo.');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenNewLocation = () => {
    setEditingLocId(null);
    setNewLocName('');
    setNewLocType('clinic');
    setNewLocAddress('');
    setLocDrawerOpen(true);
  };

  const handleOpenEditLocation = (loc: Location) => {
    setEditingLocId(loc.id);
    setNewLocName(loc.name);
    setNewLocType(loc.type);
    setNewLocAddress(loc.address ?? '');
    setLocDrawerOpen(true);
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      if (editingLocId) {
        await api.patch(`/api/v1/locations/${encodeURIComponent(editingLocId)}`, {
          name: newLocName,
          type: newLocType,
          address: newLocAddress,
        });
        showSuccess('Provozovna / výjezdní vůz byl upraven.');
      } else {
        await api.post('/api/v1/locations', {
          name: newLocName,
          type: newLocType,
          address: newLocAddress,
        });
        showSuccess('Provozovna / výjezdní vůz byl přidán.');
      }
      setEditingLocId(null);
      setNewLocName('');
      setNewLocAddress('');
      setLocDrawerOpen(false);
      await loadSettings();
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Uložení provozovny selhalo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLocation = async (loc: Location) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await api.del(`/api/v1/locations/${encodeURIComponent(loc.id)}`);
      showSuccess(`Provozovna „${loc.name}“ byla odstraněna.`);
      await loadSettings();
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Odstranění provozovny selhalo.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivateUser = async (target: User) => {
    setSaving(true);
    setErrorMsg(null);
    try {
      await api.del(`/api/v1/settings/users/${encodeURIComponent(target.id)}`);
      showSuccess(`Uživatel „${target.fullName}“ byl deaktivován.`);
      await loadSettings();
    } catch (err: any) {
      setErrorMsg(err?.message ?? 'Deaktivace uživatele selhala.');
    } finally {
      setSaving(false);
    }
  };

  const vatResolved = resolveActiveVatRate(settings.vatRateSchedule, settings.defaultVatRate);

  const handleOpenChangeVatRate = (entry: {
    category?: string;
    rate: number;
    label?: string;
  }) => {
    setVatDrawerMode('change');
    setVatCategory(entry.category ?? 'standard');
    setNewVatRate(String(entry.rate));
    setNewVatValidFrom(new Date().toISOString().slice(0, 10));
    setNewVatLabel(entry.label ?? VAT_CATEGORY_LABELS[entry.category ?? 'standard'] ?? '');
    setVatDrawerOpen(true);
  };

  const handleOpenAddVatCategory = () => {
    setVatDrawerMode('add');
    setVatCategory('');
    setNewVatRate('15');
    setNewVatValidFrom(new Date().toISOString().slice(0, 10));
    setNewVatLabel('');
    setVatDrawerOpen(true);
  };

  const handleSaveVatRate = async (e: React.FormEvent) => {
    e.preventDefault();
    const rateNum = Number(newVatRate);
    if (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 99 || !/^\d{4}-\d{2}-\d{2}$/.test(newVatValidFrom)) {
      setErrorMsg('Zadejte platnou sazbu DPH (0–99 %) a datum platnosti (RRRR-MM-DD).');
      return;
    }
    const targetCategory =
      vatDrawerMode === 'change'
        ? vatCategory || 'standard'
        : vatCategory.trim() || `custom_${Date.now()}`;
    const baseList =
      Array.isArray(settings.vatRateSchedule) && settings.vatRateSchedule.length > 0
        ? settings.vatRateSchedule
        : DEFAULT_PRACTICE_SETTINGS.vatRateSchedule ?? [];
    const nextSchedule = [
      ...baseList.filter(
        (x) => !((x.category ?? 'standard') === targetCategory && x.validFrom === newVatValidFrom)
      ),
      {
        id: `vat_${Date.now()}`,
        category: targetCategory,
        rate: rateNum,
        validFrom: newVatValidFrom,
        label:
          newVatLabel.trim() ||
          VAT_CATEGORY_LABELS[targetCategory] ||
          `Sazba ${rateNum} %`,
      },
    ].sort((a, b) => a.validFrom.localeCompare(b.validFrom));
    const resolved = resolveActiveVatRate(nextSchedule, settings.defaultVatRate);
    setVatDrawerOpen(false);
    await handleSavePreferences(
      { vatRateSchedule: nextSchedule, defaultVatRate: resolved.activeRate },
      vatDrawerMode === 'change'
        ? `Změna sazby DPH na ${rateNum} % od ${newVatValidFrom} byla naplánována.`
        : `Sazba DPH ${rateNum} % od ${newVatValidFrom} byla přidána.`
    );
  };

  const handleDeleteVatRate = async (id: string) => {
    const baseList = settings.vatRateSchedule ?? [];
    if (baseList.length <= 1) return;
    const nextSchedule = baseList.filter((x) => x.id !== id);
    const resolved = resolveActiveVatRate(nextSchedule, 21);
    await handleSavePreferences(
      { vatRateSchedule: nextSchedule, defaultVatRate: resolved.activeRate },
      'Záznam sazby DPH byl odstraněn.'
    );
  };

  const filteredApiKeys = apiKeys.filter((k) => {
    if (!keySearch.trim()) return true;
    const q = keySearch.toLowerCase();
    return k.name.toLowerCase().includes(q) || k.keyPrefix.toLowerCase().includes(q);
  });

  const filteredAuditLogs = auditLogs.filter((a) => {
    if (!auditSearch.trim()) return true;
    const q = auditSearch.toLowerCase();
    return (
      a.actorName.toLowerCase().includes(q) ||
      a.action.toLowerCase().includes(q) ||
      a.summary.toLowerCase().includes(q)
    );
  });

  const isAdmin =
    user.role === 'practice_admin' || user.role === 'vet_admin' || user.role === 'superadmin';

  const navGroups: Array<{
    group: string;
    items: Array<{ id: SettingsSection; label: string }>;
  }> = [
    {
      group: 'Můj účet',
      items: [
        { id: 'profile', label: 'Můj profil' },
        { id: 'preferences', label: 'Vzhled a předvolby' },
      ],
    },
    {
      group: 'Veterinární praxe',
      items: [
        { id: 'locations', label: 'Provozovny a pracoviště' },
        { id: 'users', label: 'Uživatelé a role' },
        { id: 'billing', label: 'Fakturace, banky a DPH' },
        { id: 'clinic_workflow', label: 'Kartotéka a ordinace' },
      ],
    },
    {
      group: 'Systém a integrace',
      items: [
        { id: 'modules', label: 'Moduly systému' },
        { id: 'ai_control', label: 'AI asistent' },
        { id: 'smtp_api', label: 'E-mail, API a registry' },
        { id: 'security', label: 'Zabezpečení a zálohy' },
      ],
    },
  ];

  return (
    <div className="vet-brevo-settings-shell">
      <aside className="vet-brevo-settings-nav no-print" aria-label="Navigace nastavení">
        <div className="vet-brevo-settings-title">Nastavení</div>
        <div className="vet-brevo-settings-nav-body">
          {navGroups.map((grp) => (
            <div key={grp.group} className="vet-brevo-settings-group">
              <div className="vet-brevo-settings-group-label">{grp.group}</div>
              {grp.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`vet-brevo-settings-item ${
                    section === item.id ? 'vet-brevo-settings-item-active' : ''
                  }`}
                  onClick={() => navigateSection(item.id)}
                >
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      </aside>

      <div className="vet-brevo-settings-content">
        {bannerMsg && (
          <div
            style={{
              marginBottom: 20,
              padding: '12px 16px',
              borderRadius: 12,
              background: '#ecfdf3',
              border: '1px solid #a6f4c5',
              color: '#065f46',
              fontSize: 14,
              fontWeight: 500,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Check size={16} />
            <span>{bannerMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div
            style={{
              marginBottom: 20,
              padding: '12px 16px',
              borderRadius: 12,
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#991b1b',
              fontSize: 14,
              fontWeight: 500,
            }}
          >
            {errorMsg}
          </div>
        )}

        {loading ? (
          <div style={{ color: 'var(--vet-text-muted)', fontSize: 14 }}>Načítám nastavení…</div>
        ) : (
          <>
            {/* 1. PROFIL (/profile/information archetype) */}
            {section === 'profile' && (
              <div>
                <div className="vet-brevo-page-header">
                  <h1 className="vet-brevo-page-h1">Můj profil</h1>
                </div>

                <UnderlineTabs
                  activeId={profileTab}
                  onChange={(id) => setProfileTab(id as 'info' | 'password' | 'legal')}
                  tabs={[
                    { id: 'info', label: 'Informace' },
                    { id: 'password', label: 'Heslo' },
                    { id: 'legal', label: 'Právní dokumenty' },
                  ]}
                />

                {profileTab === 'info' && (
                  <form onSubmit={handleSaveProfile} style={{ marginTop: 32 }}>
                    <div className="vet-brevo-profile-section">
                      <div>
                        <div className="vet-brevo-profile-section-title">Osobní údaje</div>
                        <div className="vet-brevo-profile-section-desc">
                          Přihlašovací identita lékařky nebo člena týmu.
                        </div>
                      </div>
                      <div className="vet-brevo-form-fields">
                        <Field label="E-mailová adresa" required>
                          <Input
                            type="email"
                            value={userEmail}
                            onChange={(e) => setUserEmail(e.target.value)}
                            required
                          />
                        </Field>
                        <Field label="Jméno a příjmení" required>
                          <Input
                            value={userFullName}
                            onChange={(e) => setUserFullName(e.target.value)}
                            required
                          />
                        </Field>
                        <Field label="Telefon ordinace / pohotovosti">
                          <Input
                            value={practicePhone}
                            onChange={(e) => setPracticePhone(e.target.value)}
                            placeholder="+420 602 000 000"
                          />
                        </Field>
                      </div>
                    </div>

                    <div className="vet-brevo-profile-section">
                      <div>
                        <div className="vet-brevo-profile-section-title">Údaje praxe</div>
                        <div className="vet-brevo-profile-section-desc">
                          {applyCzechTypography(
                            'Fakturační a identifikační údaje praxe používané na lékařských zprávách a dokladech.'
                          )}
                        </div>
                      </div>
                      <div className="vet-brevo-form-fields">
                        <Field label="Název veterinární praxe" required>
                          <Input
                            value={practiceName}
                            onChange={(e) => setPracticeName(e.target.value)}
                            disabled={!isAdmin}
                            required
                          />
                        </Field>
                        <Field
                          label="Webová stránka (volitelné)"
                          hint="Např. https://www.mojeveterina.cz"
                        >
                          <Input
                            value={practiceWebsite}
                            onChange={(e) => setPracticeWebsite(e.target.value)}
                            disabled={!isAdmin}
                            placeholder="https://..."
                          />
                        </Field>
                        <div className="vet-brevo-field-pair">
                          <Field label="IČO">
                            <Input
                              value={practiceIco}
                              onChange={(e) => setPracticeIco(e.target.value)}
                              disabled={!isAdmin}
                            />
                          </Field>
                          <Field label="DIČ">
                            <Input
                              value={practiceDic}
                              onChange={(e) => setPracticeDic(e.target.value)}
                              disabled={!isAdmin}
                            />
                          </Field>
                        </div>
                        <Field label="Ulice a číslo popisné">
                          <Input
                            value={practiceStreet}
                            onChange={(e) => setPracticeStreet(e.target.value)}
                            disabled={!isAdmin}
                            placeholder="Např. Veterinární 12"
                          />
                        </Field>
                        <div className="vet-brevo-field-pair">
                          <Field label="PSČ">
                            <Input
                              value={practiceZip}
                              onChange={(e) => setPracticeZip(e.target.value)}
                              disabled={!isAdmin}
                              placeholder="256 01"
                            />
                          </Field>
                          <Field label="Město">
                            <Input
                              value={practiceCity}
                              onChange={(e) => setPracticeCity(e.target.value)}
                              disabled={!isAdmin}
                              placeholder="Benešov"
                            />
                          </Field>
                        </div>
                        <Field label="Stát">
                          <Select
                            value={practiceCountry}
                            onChange={(e) => setPracticeCountry(e.target.value)}
                            disabled={!isAdmin}
                            allowCreate
                            clearable
                            searchable
                            listKey="vetivo-countries"
                            createLabel="Přidat"
                            searchPlaceholder="Vyhledat nebo přidat stát…"
                          >
                            <option value="Česká republika">Česká republika</option>
                            <option value="Slovenská republika">Slovenská republika</option>
                          </Select>
                        </Field>
                      </div>
                    </div>

                    <div className="vet-brevo-profile-section">
                      <div>
                        <div className="vet-brevo-profile-section-title">Komunikační preference</div>
                      </div>
                      <div className="vet-brevo-form-fields">
                        <label className="vet-brevo-checkbox-row">
                          <input
                            type="checkbox"
                            checked={settings.marketingUpdates}
                            onChange={(e) =>
                              setSettings((prev) => ({
                                ...prev,
                                marketingUpdates: e.target.checked,
                              }))
                            }
                          />
                          <span>
                            {applyCzechTypography(
                              'Zasílat tipy, legislativní upozornění (ÚSKVBL / EET) a novinky o aktualizacích Vetivo.'
                            )}
                          </span>
                        </label>
                        <div style={{ marginLeft: 26, display: 'flex', flexDirection: 'column', gap: 10 }}>
                          <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--vet-text)' }}>
                            Komunikační kanály:
                          </div>
                          <label className="vet-brevo-checkbox-row">
                            <input
                              type="checkbox"
                              checked={settings.communicationChannels.email}
                              onChange={(e) =>
                                setSettings((prev) => ({
                                  ...prev,
                                  communicationChannels: {
                                    ...prev.communicationChannels,
                                    email: e.target.checked,
                                  },
                                }))
                              }
                            />
                            <span>E-mail</span>
                          </label>
                          <label className="vet-brevo-checkbox-row">
                            <input
                              type="checkbox"
                              checked={settings.communicationChannels.sms}
                              onChange={(e) =>
                                setSettings((prev) => ({
                                  ...prev,
                                  communicationChannels: {
                                    ...prev.communicationChannels,
                                    sms: e.target.checked,
                                  },
                                }))
                              }
                            />
                            <span>SMS</span>
                          </label>
                        </div>

                        <div style={{ marginTop: 12 }}>
                          <Button type="submit" disabled={saving}>
                            {saving ? 'Ukládám…' : 'Uložit profil'}
                          </Button>
                        </div>
                      </div>
                    </div>
                  </form>
                )}

                {profileTab === 'password' && (
                  <div style={{ marginTop: 28, maxWidth: 632 }}>
                    <h2 style={{ margin: '0 0 18px 0', fontSize: 20, fontWeight: 700 }}>Heslo</h2>
                    <div className="vet-brevo-info-banner">
                      <span className="vet-brevo-info-icon">i</span>
                      <div style={{ fontSize: 14, lineHeight: 1.5, color: 'var(--vet-text)' }}>
                        {applyCzechTypography(
                          'Doporučujeme používat silné heslo o délce alespoň 8 znaků, které nepoužíváte v jiné službě. Po změně hesla zůstanete přihlášeni na tomto zařízení.'
                        )}
                      </div>
                    </div>
                    <form
                      onSubmit={handleChangePassword}
                      style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
                    >
                      <Field label="Současné heslo" required>
                        <Input
                          type="password"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          required
                        />
                      </Field>
                      <Field label="Nové heslo (min. 8 znaků)" required>
                        <Input
                          type="password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          minLength={8}
                          required
                        />
                      </Field>
                      <Field label="Potvrzení nového hesla" required>
                        <Input
                          type="password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          minLength={8}
                          required
                        />
                      </Field>
                      <div>
                        <Button type="submit" disabled={saving}>
                          Změnit heslo
                        </Button>
                      </div>
                    </form>
                  </div>
                )}

                {profileTab === 'legal' && (
                  <div style={{ marginTop: 28, maxWidth: 632, display: 'flex', flexDirection: 'column', gap: 28 }}>
                    <section>
                      <h2 style={{ margin: '0 0 10px 0', fontSize: 18, fontWeight: 700 }}>
                        Podmínky používání služby Vetivo
                      </h2>
                      <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6, color: 'var(--vet-text-muted)' }}>
                        {applyCzechTypography(
                          'Vaše veterinární data zůstávají vždy vaším výhradním vlastnictvím. Kdykoli si je můžete kompletně vyexportovat v otevřeném formátu JSON a HTML archivu Vetivo LITE bez jakéhokoli uzamčení.'
                        )}
                      </p>
                    </section>
                    <section>
                      <h2 style={{ margin: '0 0 10px 0', fontSize: 18, fontWeight: 700 }}>
                        Smlouva o zpracování osobních údajů (GDPR / DPA)
                      </h2>
                      <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.6, color: 'var(--vet-text-muted)' }}>
                        {applyCzechTypography(
                          'Zpracování údajů klientů, majitelů pacientů, zdravotní dokumentace i evidence léčiv (ÚSKVBL, ochranné lhůty, EET 2.0) podléhá nařízení GDPR a zákonu č. 166/1999 Sb. o veterinární péči.'
                        )}
                      </p>
                    </section>
                  </div>
                )}
              </div>
            )}

            {/* 2. VZHLED, PŘEDVOLBY A NOTIFIKACE */}
            {section === 'preferences' && (
              <div>
                <div className="vet-brevo-page-header" style={{ marginBottom: 16 }}>
                  <div>
                    <h1 className="vet-brevo-page-h1">Vzhled a předvolby</h1>
                    <p style={{ margin: '6px 0 0 0', fontSize: 14, color: 'var(--vet-text-muted)' }}>
                      Přizpůsobení barev, velikosti písma, vzdušnosti, kontrastu, jazyka a notifikací.
                    </p>
                  </div>
                </div>

                <UnderlineTabs
                  activeId={prefTab}
                  onChange={(id) => setPrefTab(id as 'appearance' | 'locale' | 'notifications')}
                  tabs={[
                    { id: 'appearance', label: 'Vzhled a přístupnost' },
                    { id: 'locale', label: 'Jazyk a formáty' },
                    { id: 'notifications', label: 'Notifikace a upozornění' },
                  ]}
                />

                {prefTab === 'appearance' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 24, marginTop: 24, maxWidth: 760 }}>
                    {/* 1. Základní barva */}
                    <Card
                      title="Základní barva rozhraní"
                      subtitle="Ovlivňuje tlačítka, aktivní položky menu, záložky, přepínače i zvýraznění fokusů."
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                          {ACCENT_PRESETS.map((preset) => {
                            const active =
                              appearance.accentHex.toLowerCase() === preset.hex.toLowerCase();
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() => updateAppearance({ accentHex: preset.hex })}
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 8,
                                  padding: '7px 13px',
                                  borderRadius: 12,
                                  border: active
                                    ? `2px solid ${preset.hex}`
                                    : '1px solid var(--vet-border)',
                                  background: active ? 'var(--vet-iris-soft)' : 'var(--vet-surface)',
                                  color: 'var(--vet-text)',
                                  fontFamily: 'inherit',
                                  fontSize: 'var(--vet-font-size-sm)',
                                  fontWeight: active ? 600 : 500,
                                  cursor: 'pointer',
                                }}
                              >
                                <span
                                  style={{
                                    width: 16,
                                    height: 16,
                                    borderRadius: 999,
                                    background: preset.hex,
                                    border: '1px solid rgba(0,0,0,0.12)',
                                    flexShrink: 0,
                                  }}
                                />
                                {preset.label}
                              </button>
                            );
                          })}

                          <label
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 8,
                              padding: '6px 12px',
                              borderRadius: 12,
                              border: '1px solid var(--vet-border)',
                              background: 'var(--vet-surface)',
                              fontSize: 'var(--vet-font-size-sm)',
                              fontWeight: 500,
                              cursor: 'pointer',
                            }}
                          >
                            <input
                              type="color"
                              value={appearance.accentHex}
                              onChange={(e) => updateAppearance({ accentHex: e.target.value })}
                              style={{
                                width: 22,
                                height: 22,
                                border: 'none',
                                padding: 0,
                                background: 'transparent',
                                cursor: 'pointer',
                              }}
                            />
                            <span>Vlastní ({appearance.accentHex.toUpperCase()})</span>
                          </label>
                        </div>

                        {(() => {
                          const ratioWhite = computeContrastRatio(appearance.accentHex, '#ffffff');
                          const ratioDark = computeContrastRatio(appearance.accentHex, '#11111a');
                          const best = Math.max(ratioWhite, ratioDark);
                          return (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                              <Badge tone={best >= 4.5 ? 'success' : 'warning'}>
                                Kontrast textu na tlačítkách: {best}:1 ({best >= 7 ? 'WCAG AAA' : best >= 4.5 ? 'WCAG AA' : 'nižší kontrast'})
                              </Badge>
                              <span style={{ fontSize: 'var(--vet-font-size-sm)', color: 'var(--vet-text-muted)' }}>
                                Barva textu na tlačítkách se automaticky přizpůsobí podle jasu zvolené barvy.
                              </span>
                            </div>
                          );
                        })()}
                      </div>
                    </Card>

                    {/* 2. Velikost písma */}
                    <Card
                      title="Velikost písma"
                      subtitle="Jednotně škáluje text ve všech formulářích, tabulkách, panelech i tlačítkách (85 % – 115 %)."
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={appearance.fontScalePct <= 85}
                            onClick={() =>
                              updateAppearance({
                                fontScalePct: Math.max(85, appearance.fontScalePct - 5),
                              })
                            }
                          >
                            A− (−5 %)
                          </Button>
                          <div
                            className="tabular-nums"
                            style={{
                              minWidth: 72,
                              textAlign: 'center',
                              fontWeight: 700,
                              fontSize: 18,
                              color: 'var(--vet-iris)',
                            }}
                          >
                            {appearance.fontScalePct} %
                          </div>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={appearance.fontScalePct >= 115}
                            onClick={() =>
                              updateAppearance({
                                fontScalePct: Math.min(115, appearance.fontScalePct + 5),
                              })
                            }
                          >
                            A+ (+5 %)
                          </Button>

                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginLeft: 8 }}>
                            {[85, 90, 95, 100, 105, 110, 115].map((pct) => {
                              const active = appearance.fontScalePct === pct;
                              return (
                                <button
                                  key={pct}
                                  type="button"
                                  onClick={() => updateAppearance({ fontScalePct: pct })}
                                  style={{
                                    padding: '5px 10px',
                                    borderRadius: 8,
                                    border: active
                                      ? '1.5px solid var(--vet-iris)'
                                      : '1px solid var(--vet-border)',
                                    background: active ? 'var(--vet-iris-soft)' : 'var(--vet-surface)',
                                    color: active ? 'var(--vet-iris)' : 'var(--vet-text-muted)',
                                    fontFamily: 'inherit',
                                    fontSize: 13,
                                    fontWeight: active ? 600 : 500,
                                    cursor: 'pointer',
                                  }}
                                >
                                  {pct} %
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </Card>

                    {/* 3. Vzdušnost (Hustota) */}
                    <Card
                      title="Vzdušnost rozhraní (hustota)"
                      subtitle="Určuje výšku řádků tabulek, polí formulářů a rozestupy karet."
                    >
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
                        {(
                          [
                            {
                              id: 'compact',
                              title: 'Kompaktní',
                              desc: 'Více řádků na obrazovce, úsporné okraje (42 px).',
                            },
                            {
                              id: 'balanced',
                              title: 'Vyvážená',
                              desc: 'Zlatý střed pro každodenní práci (48 px).',
                            },
                            {
                              id: 'airy',
                              title: 'Vzdušná',
                              desc: 'Velkorysé rozestupy a snadné klikání (56 px).',
                            },
                          ] as Array<{ id: UiDensity; title: string; desc: string }>
                        ).map((opt) => {
                          const active = appearance.density === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateAppearance({ density: opt.id })}
                              style={{
                                padding: 14,
                                borderRadius: 12,
                                border: active
                                  ? '2px solid var(--vet-iris)'
                                  : '1px solid var(--vet-border)',
                                background: active ? 'var(--vet-iris-soft)' : 'var(--vet-surface)',
                                textAlign: 'left',
                                fontFamily: 'inherit',
                                cursor: 'pointer',
                              }}
                            >
                              <div
                                style={{
                                  fontWeight: 600,
                                  color: active ? 'var(--vet-iris)' : 'var(--vet-text)',
                                }}
                              >
                                {opt.title}
                              </div>
                              <div
                                style={{
                                  marginTop: 4,
                                  fontSize: 'var(--vet-font-size-sm)',
                                  color: 'var(--vet-text-muted)',
                                }}
                              >
                                {opt.desc}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </Card>

                    {/* 4. Kontrast (WCAG 2.2) */}
                    <Card
                      title="Kontrast a čitelnost (WCAG 2.2)"
                      subtitle="Zvyšuje výraznost ohraničení, tmavost písma a fokusových rámečků – vhodné i na přímé slunce v terénu."
                    >
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
                        {(
                          [
                            {
                              id: 'normal',
                              title: 'Standardní kontrast',
                              desc: 'Jemné okraje a klidný moderní vzhled do interiéru.',
                            },
                            {
                              id: 'high',
                              title: 'Vysoký kontrast',
                              desc: 'Silnější rámečky polí, tmavší text a výrazné zaostření prvků.',
                            },
                          ] as Array<{ id: UiContrast; title: string; desc: string }>
                        ).map((opt) => {
                          const active = appearance.contrast === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => updateAppearance({ contrast: opt.id })}
                              style={{
                                padding: 14,
                                borderRadius: 12,
                                border: active
                                  ? '2px solid var(--vet-iris)'
                                  : '1px solid var(--vet-border)',
                                background: active ? 'var(--vet-iris-soft)' : 'var(--vet-surface)',
                                textAlign: 'left',
                                fontFamily: 'inherit',
                                cursor: 'pointer',
                              }}
                            >
                              <div
                                style={{
                                  fontWeight: 600,
                                  color: active ? 'var(--vet-iris)' : 'var(--vet-text)',
                                }}
                              >
                                {opt.title}
                              </div>
                              <div
                                style={{
                                  marginTop: 4,
                                  fontSize: 'var(--vet-font-size-sm)',
                                  color: 'var(--vet-text-muted)',
                                }}
                              >
                                {opt.desc}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </Card>

                    {/* 5. Živý náhled + Reset */}
                    <Card
                      title="Živý náhled formuláře"
                      subtitle="Změny se ukládají automaticky a projevují se okamžitě v celé aplikaci."
                      actions={
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            saveAppearancePreferences({ ...DEFAULT_APPEARANCE });
                            setAppearance({ ...DEFAULT_APPEARANCE });
                            showSuccess('Výchozí vzhled Vetivo byl obnoven.');
                          }}
                        >
                          Obnovit výchozí vzhled
                        </Button>
                      }
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        <div className="vet-form-row">
                          <Field label="Ukázkové textové pole">
                            <Input value="Rex – vyšetření ucha" readOnly />
                          </Field>
                          <Field label="Stav záznamu">
                            <div style={{ display: 'flex', gap: 8, alignItems: 'center', height: 'var(--vet-control-height)' }}>
                              <Badge tone="info">Aktivní</Badge>
                              <Badge tone="success">Vyřízeno</Badge>
                            </div>
                          </Field>
                        </div>
                        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                          <Button size="sm">Primární akce</Button>
                          <Button size="sm" variant="secondary">Sekundární tlačítko</Button>
                          <Button size="sm" variant="tertiary">Zrušit</Button>
                          <Switch checked onChange={() => {}} label="Aktivní přepínač" />
                        </div>
                      </div>
                    </Card>
                  </div>
                )}

                {prefTab === 'locale' && (
                  <div className="vet-brevo-narrow-stack" style={{ marginTop: 24 }}>
                    <div>
                      <h3 className="vet-brevo-subsection-title">Jazyk rozhraní</h3>
                      <div className="vet-brevo-locale-grid">
                        {(
                          [
                            { id: 'cs', title: 'Čeština', sub: 'Česká republika (výchozí)' },
                            { id: 'sk', title: 'Slovenčina', sub: 'Slovenská republika' },
                            { id: 'en', title: 'English', sub: 'International' },
                          ] as const
                        ).map((loc) => (
                          <button
                            key={loc.id}
                            type="button"
                            className={`vet-brevo-locale-tile ${
                              settings.language === loc.id ? 'vet-brevo-locale-tile-active' : ''
                            }`}
                            onClick={() => setSettings((prev) => ({ ...prev, language: loc.id }))}
                          >
                            <div style={{ fontWeight: 700, fontSize: 15 }}>{loc.title}</div>
                            <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                              {loc.sub}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div style={{ maxWidth: 340 }}>
                      <Field label="Časové pásmo">
                        <Select
                          value={settings.timezone}
                          onChange={(e) =>
                            setSettings((prev) => ({ ...prev, timezone: e.target.value }))
                          }
                        >
                          <option value="Europe/Prague">(GMT+01:00) Praha</option>
                          <option value="Europe/Bratislava">(GMT+01:00) Bratislava</option>
                          <option value="UTC">(GMT+00:00) UTC</option>
                        </Select>
                      </Field>
                    </div>

                    <div>
                      <h3 className="vet-brevo-subsection-title">Formát času</h3>
                      <div className="vet-brevo-radio-row">
                        <label className="vet-brevo-radio-label">
                          <input
                            type="radio"
                            name="timeFormat"
                            checked={settings.timeFormat === '24h'}
                            onChange={() => setSettings((prev) => ({ ...prev, timeFormat: '24h' }))}
                          />
                          <span>24 hodin</span>
                        </label>
                        <label className="vet-brevo-radio-label">
                          <input
                            type="radio"
                            name="timeFormat"
                            checked={settings.timeFormat === '12h'}
                            onChange={() => setSettings((prev) => ({ ...prev, timeFormat: '12h' }))}
                          />
                          <span>12 hodin</span>
                        </label>
                      </div>
                    </div>

                    <div>
                      <h3 className="vet-brevo-subsection-title">Formát data</h3>
                      <div className="vet-brevo-radio-row">
                        {(['DD.MM.YYYY', 'DD-MM-YYYY', 'YYYY-MM-DD'] as const).map((fmt) => (
                          <label key={fmt} className="vet-brevo-radio-label">
                            <input
                              type="radio"
                              name="dateFormat"
                              checked={settings.dateFormat === fmt}
                              onChange={() => setSettings((prev) => ({ ...prev, dateFormat: fmt }))}
                            />
                            <span>{fmt}</span>
                          </label>
                        ))}
                      </div>
                    </div>

                    <div>
                      <Button
                        onClick={() =>
                          handleSavePreferences(
                            {
                              language: settings.language,
                              timezone: settings.timezone,
                              timeFormat: settings.timeFormat,
                              dateFormat: settings.dateFormat,
                            },
                            'Jazyk a formáty byly uloženy.'
                          )
                        }
                        disabled={saving}
                      >
                        Uložit nastavení
                      </Button>
                    </div>
                  </div>
                )}

                {prefTab === 'notifications' && (
                  <div className="vet-brevo-narrow-stack" style={{ marginTop: 24 }}>
                    <Switch
                      checked={settings.crmNotifications.newVisit}
                      onChange={(val) =>
                        setSettings((prev) => ({
                          ...prev,
                          crmNotifications: { ...prev.crmNotifications, newVisit: val },
                        }))
                      }
                      label="Nová naplánovaná návštěva nebo požadavek z klientského portálu"
                    />
                    <Switch
                      checked={settings.crmNotifications.vaccineReminder}
                      onChange={(val) =>
                        setSettings((prev) => ({
                          ...prev,
                          crmNotifications: { ...prev.crmNotifications, vaccineReminder: val },
                        }))
                      }
                      label="Blížící se termín přeočkování, kontroly nebo ochranné lhůty"
                    />
                    <Switch
                      checked={settings.crmNotifications.labResult}
                      onChange={(val) =>
                        setSettings((prev) => ({
                          ...prev,
                          crmNotifications: { ...prev.crmNotifications, labResult: val },
                        }))
                      }
                      label="Doručený laboratorní výsledek"
                    />
                    <Switch
                      checked={settings.crmNotifications.overdueInvoice}
                      onChange={(val) =>
                        setSettings((prev) => ({
                          ...prev,
                          crmNotifications: { ...prev.crmNotifications, overdueInvoice: val },
                        }))
                      }
                      label="Faktura po splatnosti"
                    />
                    <Switch
                      checked={settings.notifyLowStock}
                      onChange={(val) => setSettings((prev) => ({ ...prev, notifyLowStock: val }))}
                      label={`Upozornit při poklesu zásoby léčiva pod limit (${settings.lowStockThreshold} ks)`}
                    />
                    <Switch
                      checked={settings.notifyActivity}
                      onChange={(val) => setSettings((prev) => ({ ...prev, notifyActivity: val }))}
                      label="Zobrazovat informační notifikace o běžné aktivitě v aplikaci"
                    />

                    <div>
                      <Button
                        onClick={() =>
                          handleSavePreferences(
                            {
                              crmNotifications: settings.crmNotifications,
                              notifyLowStock: settings.notifyLowStock,
                              notifyActivity: settings.notifyActivity,
                            },
                            'Notifikace a upozornění byly uloženy.'
                          )
                        }
                        disabled={saving}
                      >
                        Uložit notifikace
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 4. UŽIVATELÉ A ROLE */}
            {section === 'users' && (
              <div>
                <div className="vet-brevo-page-header">
                  <div>
                    <h1 className="vet-brevo-page-h1">Uživatelé a role</h1>
                    <p style={{ margin: '6px 0 0 0', fontSize: 14, color: 'var(--vet-text-muted)' }}>
                      Správa přístupů veterinárních lékařů, sester a účetních v rámci praxe.
                    </p>
                  </div>
                  {isAdmin && (
                    <Button onClick={() => setUserDrawerOpen(true)}>
                      <Plus size={16} /> Přidat uživatele
                    </Button>
                  )}
                </div>

                <DataTable
                  rows={teamUsers}
                  rowKey={(u) => u.id}
                  paginated
                  columns={[
                    {
                      key: 'name',
                      header: 'Jméno',
                      sortValue: (u) => u.fullName,
                      render: (u) => <strong>{u.fullName}</strong>,
                    },
                    {
                      key: 'email',
                      header: 'E-mail',
                      sortValue: (u) => u.email,
                      render: (u) => u.email,
                    },
                    {
                      key: 'role',
                      header: 'Role',
                      render: (u) => (
                        <Badge
                          tone={
                            u.role === 'practice_admin' || u.role === 'vet_admin'
                              ? 'info'
                              : u.role === 'vet_doctor'
                                ? 'success'
                                : 'neutral'
                          }
                        >
                          {ROLE_LABELS[u.role] ?? u.role}
                        </Badge>
                      ),
                    },
                    {
                      key: 'state',
                      header: 'Stav',
                      render: (u) =>
                        u.isActive ? (
                          <Badge tone="success">Aktivní</Badge>
                        ) : (
                          <Badge tone="neutral">Neaktivní</Badge>
                        ),
                    },
                    ...(isAdmin
                      ? [
                          {
                            key: 'actions',
                            header: 'Akce',
                            render: (u: User) =>
                              u.id === user.id ? (
                                <Badge tone="info">Váš účet</Badge>
                              ) : u.isActive ? (
                                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={saving}
                                    onClick={() => {
                                      setResetPwdUser(u);
                                      setResetPwdValue('');
                                      setResetPwdCopied(false);
                                    }}
                                  >
                                    <KeyRound size={14} /> Nové heslo
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    disabled={saving}
                                    onClick={() => handleDeactivateUser(u)}
                                  >
                                    <Trash2 size={14} /> Deaktivovat
                                  </Button>
                                </div>
                              ) : (
                                <span style={{ color: 'var(--vet-text-muted)' }}>—</span>
                              ),
                          },
                        ]
                      : []),
                  ]}
                />
              </div>
            )}

            {/* 5. PROVOZOVNY A PRACOVIŠTĚ */}
            {section === 'locations' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
                <div className="vet-brevo-page-header" style={{ marginBottom: 0 }}>
                  <div>
                    <h1 className="vet-brevo-page-h1">Provozovny a pracoviště</h1>
                    <p style={{ margin: '6px 0 0 0', fontSize: 14, color: 'var(--vet-text-muted)' }}>
                      Kamenné ordinace, mobilní ordinace a další pracoviště vaší praxe.
                    </p>
                  </div>
                  {isAdmin && (
                    <Button onClick={handleOpenNewLocation}>
                      <Plus size={16} /> Přidat pracoviště
                    </Button>
                  )}
                </div>

                <DataTable
                  rows={locations}
                  rowKey={(l) => l.id}
                  columns={[
                    {
                      key: 'name',
                      header: 'Název pracoviště',
                      render: (l) => <strong>{l.name}</strong>,
                    },
                    {
                      key: 'type',
                      header: 'Typ pracoviště',
                      render: (l) => (
                        <Badge tone="info">{LOCATION_TYPE_LABELS[l.type] ?? l.type}</Badge>
                      ),
                    },
                    {
                      key: 'address',
                      header: 'Adresa / stanoviště',
                      render: (l) => l.address || '—',
                    },
                    ...(isAdmin
                      ? [
                          {
                            key: 'actions',
                            header: 'Akce',
                            render: (l: Location) => (
                              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={saving}
                                  onClick={() => handleOpenEditLocation(l)}
                                >
                                  <Pencil size={14} /> Upravit
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={saving || locations.length <= 1}
                                  title={
                                    locations.length <= 1
                                      ? 'Praxe musí mít alespoň jedno aktivní pracoviště'
                                      : 'Odstranit pracoviště'
                                  }
                                  onClick={() => handleDeleteLocation(l)}
                                >
                                  <Trash2 size={14} /> Smazat
                                </Button>
                              </div>
                            ),
                          },
                        ]
                      : []),
                  ]}
                />
              </div>
            )}

            {/* 5b. FAKTURACE, BANKY A DPH */}
            {section === 'billing' && (
              <div>
                <div className="vet-brevo-page-header" style={{ marginBottom: 16 }}>
                  <div>
                    <h1 className="vet-brevo-page-h1">Fakturace, banky a DPH</h1>
                    <p style={{ margin: '6px 0 0 0', fontSize: 14, color: 'var(--vet-text-muted)' }}>
                      Bankovní účet pro SPAYD QR platby, splatnost faktur, měna a české sazby DPH.
                    </p>
                  </div>
                  {billingTab === 'vat' && isAdmin && (
                    <Button onClick={handleOpenAddVatCategory}>
                      <Plus size={16} /> Přidat další sazbu
                    </Button>
                  )}
                </div>

                <UnderlineTabs
                  activeId={billingTab}
                  onChange={(v) => setBillingTab(v as 'bank' | 'vat')}
                  tabs={[
                    { id: 'bank', label: 'Banka a splatnost' },
                    { id: 'vat', label: 'Sazby DPH', count: vatResolved.entries.length },
                  ]}
                />

                {billingTab === 'bank' && (
                  <form
                    onSubmit={handleSaveBilling}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 18,
                      maxWidth: 520,
                      marginTop: 24,
                    }}
                  >
                    <Field label="Bankovní účet / IBAN (pro SPAYD QR platby)">
                      <Input
                        value={practiceIban}
                        onChange={(e) => setPracticeIban(e.target.value)}
                        placeholder="CZ6508000000192000145399"
                        disabled={!isAdmin}
                      />
                    </Field>

                    <Field label="Výchozí splatnost faktur (dny)">
                      <Input
                        type="number"
                        min={1}
                        max={365}
                        value={String(settings.invoiceDueDays)}
                        onChange={(e) =>
                          setSettings((prev) => ({
                            ...prev,
                            invoiceDueDays: Math.max(1, Number(e.target.value) || 14),
                          }))
                        }
                        disabled={!isAdmin}
                      />
                    </Field>

                    <div>
                      <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 8 }}>
                        Výchozí měna dokladů
                      </div>
                      <div className="vet-brevo-radio-row">
                        {(['CZK', 'EUR'] as const).map((cur) => (
                          <label key={cur} className="vet-brevo-radio-label">
                            <input
                              type="radio"
                              name="billingCurrency"
                              checked={settings.currency === cur}
                              onChange={() => setSettings((prev) => ({ ...prev, currency: cur }))}
                              disabled={!isAdmin}
                            />
                            <span>
                              {cur === 'CZK' ? 'CZK – Česká koruna (Kč)' : 'EUR – Euro (€)'}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>

                    <Switch
                      checked={settings.emailInvoices}
                      onChange={(val) =>
                        setSettings((prev) => ({ ...prev, emailInvoices: val }))
                      }
                      label="Zasílat kopie vystavených dokladů a měsíční souhrn e-mailem"
                    />

                    {isAdmin && (
                      <div style={{ marginTop: 4 }}>
                        <Button type="submit" disabled={saving}>
                          Uložit fakturační nastavení
                        </Button>
                      </div>
                    )}
                  </form>
                )}

                {billingTab === 'vat' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 20, marginTop: 24 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 16,
                        flexWrap: 'wrap',
                        padding: '14px 18px',
                        borderRadius: 14,
                        border: '1px solid var(--vet-border)',
                        background: 'var(--vet-surface)',
                      }}
                    >
                      <Switch
                        checked={practiceVatPayer}
                        onChange={(v) => void handleToggleVatPayer(v)}
                        label="Praxe je plátcem DPH"
                      />
                      <Badge tone={practiceVatPayer ? 'info' : 'neutral'}>
                        {practiceVatPayer ? 'Plátce DPH' : 'Neplátce DPH (0 %)'}
                      </Badge>
                    </div>

                    <div className="vet-brevo-info-banner" style={{ marginBottom: 0 }}>
                      <span className="vet-brevo-info-icon">i</span>
                      <div>
                        <div style={{ fontWeight: 700, marginBottom: 4 }}>
                          Zákonné sazby DPH v České republice (od 1. 1. 2024)
                        </div>
                        <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                          {applyCzechTypography(
                            'V ČR platí dvě zákonné sazby DPH: základní 21 % (veterinární služby, vyšetření, operace) a snížená 12 % (samostatný prodej veterinárních léčiv dle přílohy č. 3 zákona o DPH), plus 0 % pro osvobozená plnění či neplátce. Pokud se zákonná sazba od určitého data změní, klikněte u dané sazby na „Změnit od data“ – od zvoleného dne se automaticky aktivuje nová výše a původní se přesune do historie.'
                          )}
                        </div>
                      </div>
                    </div>

                    <DataTable
                      rows={vatResolved.entries}
                      rowKey={(v) => v.id}
                      columns={[
                        {
                          key: 'category',
                          header: 'Kategorie',
                          render: (v) => (
                            <strong>
                              {VAT_CATEGORY_LABELS[v.category ?? 'standard'] ?? v.category}
                            </strong>
                          ),
                        },
                        {
                          key: 'rate',
                          header: 'Sazba',
                          numeric: true,
                          render: (v) => <strong className="tabular-nums">{v.rate} %</strong>,
                        },
                        {
                          key: 'label',
                          header: 'Použití / popis',
                          render: (v) => v.label || '—',
                        },
                        {
                          key: 'from',
                          header: 'Platná od',
                          numeric: true,
                          render: (v) => v.validFrom,
                        },
                        {
                          key: 'status',
                          header: 'Stav',
                          render: (v) =>
                            v.status === 'active' ? (
                              <Badge tone="success">Aktivní</Badge>
                            ) : v.status === 'scheduled' ? (
                              <Badge tone="info">Naplánováno</Badge>
                            ) : (
                              <Badge tone="neutral">Historická</Badge>
                            ),
                        },
                        ...(isAdmin
                          ? [
                              {
                                key: 'actions',
                                header: 'Akce',
                                render: (v: {
                                  id: string;
                                  category?: string;
                                  rate: number;
                                  label?: string;
                                  status: 'active' | 'scheduled' | 'inactive';
                                }) => (
                                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                                    {v.status === 'active' && (
                                      <Button
                                        size="sm"
                                        variant="secondary"
                                        disabled={saving}
                                        onClick={() => handleOpenChangeVatRate(v)}
                                      >
                                        <Pencil size={14} /> Změnit od data
                                      </Button>
                                    )}
                                    {(v.status !== 'active' ||
                                      !['standard', 'reduced', 'zero'].includes(
                                        v.category ?? 'standard'
                                      )) &&
                                      vatResolved.entries.length > 1 && (
                                        <Button
                                          size="sm"
                                          variant="secondary"
                                          disabled={saving}
                                          onClick={() => handleDeleteVatRate(v.id)}
                                        >
                                          <Trash2 size={14} /> Smazat
                                        </Button>
                                      )}
                                  </div>
                                ),
                              },
                            ]
                          : []),
                      ]}
                    />
                  </div>
                )}
              </div>
            )}

            {/* 6. MODULY PRAXE */}
            {section === 'modules' && (
              <div>
                <div className="vet-brevo-page-header">
                  <div>
                    <h1 className="vet-brevo-page-h1">Moduly systému</h1>
                    <p style={{ margin: '6px 0 0 0', fontSize: 14, color: 'var(--vet-text-muted)' }}>
                      Zapínejte pouze moduly, které vaše ordinace nebo terénní praxe skutečně využívá.
                    </p>
                  </div>
                </div>
                <DataTable
                  rows={Object.keys(moduleDescriptions) as ModuleId[]}
                  rowKey={(id) => id}
                  columns={[
                    {
                      key: 'id',
                      header: 'Kód',
                      numeric: true,
                      render: (id) => <strong>{id}</strong>,
                    },
                    {
                      key: 'name',
                      header: 'Modul a účel',
                      render: (id) => (
                        <div>
                          <div style={{ fontWeight: 600 }}>{moduleDescriptions[id].name}</div>
                          <div style={{ fontSize: 13.5, color: 'var(--vet-text-muted)', marginTop: 2 }}>
                            {moduleDescriptions[id].desc}
                          </div>
                        </div>
                      ),
                    },
                    {
                      key: 'state',
                      header: 'Stav',
                      render: (id) =>
                        modules[id] ? (
                          <Badge tone="success">Aktivní</Badge>
                        ) : (
                          <Badge tone="danger">Vypnuto</Badge>
                        ),
                    },
                    {
                      key: 'action',
                      header: 'Přepínač',
                      render: (id) => (
                        <Switch
                          checked={Boolean(modules[id])}
                          onChange={() => onToggleModule(id)}
                          label={modules[id] ? 'Zapnuto' : 'Vypnuto'}
                        />
                      ),
                    },
                  ]}
                />
              </div>
            )}

            {/* 7. SMTP, API & INTEGRACE (/settings/keys/smtp archetype) */}
            {section === 'smtp_api' && (
              <div>
                <div className="vet-brevo-page-header">
                  <h1 className="vet-brevo-page-h1">E-mail, API a registry</h1>
                  {isAdmin && (
                    <Button onClick={() => setKeyDrawerOpen(true)}>
                      <Plus size={16} /> Vygenerovat API klíč
                    </Button>
                  )}
                </div>

                <UnderlineTabs
                  activeId={smtpTab}
                  onChange={(id) => setSmtpTab(id as 'smtp' | 'keys' | 'uskvbl')}
                  tabs={[
                    { id: 'smtp', label: 'SMTP a e-maily' },
                    { id: 'keys', label: 'API klíče', count: apiKeys.filter((k) => k.status === 'active').length },
                    { id: 'uskvbl', label: 'ÚSKVBL & EET' },
                  ]}
                />

                {createdSecretKey && (
                  <div
                    style={{
                      marginTop: 20,
                      padding: 18,
                      borderRadius: 12,
                      background: '#ecfdf3',
                      border: '1px solid #86efac',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div style={{ fontWeight: 700, color: '#065f46' }}>
                      Nový API klíč byl vytvořen – zkopírujte si jej ihned (podruhé se nezobrazí):
                    </div>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                      <code
                        style={{
                          padding: '8px 12px',
                          background: '#ffffff',
                          borderRadius: 8,
                          border: '1px solid #d1fae5',
                          fontSize: 13,
                        }}
                      >
                        {createdSecretKey}
                      </code>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={async () => {
                          await navigator.clipboard?.writeText(createdSecretKey);
                          setCopiedSecret(true);
                        }}
                      >
                        <Copy size={14} /> {copiedSecret ? 'Zkopírováno' : 'Kopírovat'}
                      </Button>
                    </div>
                  </div>
                )}

                {smtpTab === 'smtp' && (
                  <div style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
                    <Card
                      title="Nastavení odchozího SMTP serveru"
                      subtitle="Slouží pro ostré odesílání faktur a účtenek klientům, obnovování zapomenutých hesel a připomínek očkování z vaší vlastní schránky (pro Webglobe: smtp.webglobe.cz, port 465 SSL/TLS nebo 587 STARTTLS)."
                    >
                      <div style={{ maxWidth: 560, display: 'flex', flexDirection: 'column', gap: 16 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                          <Badge tone={smtpStatus.configured ? 'success' : 'warning'}>
                            {smtpStatus.configured
                              ? 'SMTP aktivní (heslo uloženo)'
                              : 'SMTP heslo není nastaveno (používá se záložní pošta serveru)'}
                          </Badge>
                        </div>

                        <Field label="SMTP hostitel">
                          <Input
                            value={settings.smtpHost}
                            onChange={(e) => setSettings((prev) => ({ ...prev, smtpHost: e.target.value }))}
                            placeholder="smtp.webglobe.cz"
                          />
                        </Field>
                        <div className="vet-brevo-field-pair">
                          <Field label="Port">
                            <Input
                              type="number"
                              value={String(settings.smtpPort)}
                              onChange={(e) =>
                                setSettings((prev) => ({
                                  ...prev,
                                  smtpPort: Number(e.target.value) || 465,
                                }))
                              }
                            />
                          </Field>
                          <Field label="Šifrování">
                            <Select
                              value={settings.smtpEncryption ?? 'ssl'}
                              onChange={(e) => {
                                const enc = e.target.value as 'tls' | 'ssl' | 'none';
                                setSettings((prev) => ({
                                  ...prev,
                                  smtpEncryption: enc,
                                  smtpPort: enc === 'ssl' ? 465 : enc === 'tls' ? 587 : 25,
                                }));
                              }}
                            >
                              <option value="ssl">SSL/TLS (port 465 – doporučeno)</option>
                              <option value="tls">STARTTLS (port 587)</option>
                              <option value="none">Bez šifrování (port 25)</option>
                            </Select>
                          </Field>
                        </div>
                        <Field label="Přihlašovací jméno (SMTP login / e-mail schránky)">
                          <Input
                            type="email"
                            value={settings.smtpLogin}
                            onChange={(e) => setSettings((prev) => ({ ...prev, smtpLogin: e.target.value }))}
                            placeholder="info@vetivo.cz"
                          />
                        </Field>
                        <Field
                          label="SMTP heslo"
                          hint={
                            smtpStatus.hasPassword
                              ? 'Heslo je bezpečně uloženo na serveru. Nechte prázdné pro zachování stávajícího hesla.'
                              : 'Heslo ke schránce na Webglobe (nebo aplikační heslo pro Gmail / Seznam).'
                          }
                        >
                          <Input
                            type="password"
                            autoComplete="new-password"
                            value={smtpPasswordInput}
                            onChange={(e) => setSmtpPasswordInput(e.target.value)}
                            placeholder={smtpStatus.hasPassword ? '•••••••• (uloženo)' : 'Zadejte heslo k e-mailové schránce'}
                          />
                        </Field>
                        <div className="vet-brevo-field-pair">
                          <Field label="Jméno odesílatele">
                            <Input
                              value={settings.smtpFromName}
                              onChange={(e) =>
                                setSettings((prev) => ({ ...prev, smtpFromName: e.target.value }))
                              }
                              placeholder="Vetivo Ordinace"
                            />
                          </Field>
                          <Field label="E-mail odesílatele (volitelné)">
                            <Input
                              type="email"
                              value={settings.smtpFromEmail ?? ''}
                              onChange={(e) =>
                                setSettings((prev) => ({ ...prev, smtpFromEmail: e.target.value }))
                              }
                              placeholder={settings.smtpLogin || 'info@vetivo.cz'}
                            />
                          </Field>
                        </div>

                        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                          <Button disabled={saving} onClick={() => void handleSaveSmtp(false)}>
                            {saving ? 'Ukládám…' : 'Uložit SMTP nastavení'}
                          </Button>
                          {smtpStatus.hasPassword && (
                            <Button
                              variant="tertiary"
                              disabled={saving}
                              onClick={() => void handleSaveSmtp(true)}
                            >
                              Odstranit uložené heslo
                            </Button>
                          )}
                        </div>
                      </div>
                    </Card>

                    <Card
                      title="Odeslat testovací e-mail"
                      subtitle="Ověřte naživo, že se Vetivo připojí k vašemu SMTP serveru a zpráva dorazí do schránky."
                    >
                      <div style={{ maxWidth: 560, display: 'flex', flexDirection: 'column', gap: 14 }}>
                        <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                          <div style={{ flex: 1, minWidth: 240 }}>
                            <Field label="Cílový e-mail pro test">
                              <Input
                                type="email"
                                value={smtpTestEmail}
                                onChange={(e) => setSmtpTestEmail(e.target.value)}
                                placeholder={user.email}
                              />
                            </Field>
                          </div>
                          <Button
                            variant="secondary"
                            disabled={smtpTesting}
                            onClick={() => void handleTestSmtp()}
                          >
                            {smtpTesting ? 'Odesílám test…' : 'Odeslat testovací e-mail'}
                          </Button>
                        </div>
                        {smtpTestResult && (
                          <div
                            className={`vet-badge ${smtpTestResult.ok ? 'vet-badge-success' : 'vet-badge-danger'}`}
                            style={{
                              borderRadius: 12,
                              padding: '10px 14px',
                              whiteSpace: 'normal',
                              lineHeight: 1.45,
                            }}
                          >
                            {smtpTestResult.text}
                          </div>
                        )}
                      </div>
                    </Card>
                  </div>
                )}

                {smtpTab === 'keys' && (
                  <div style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 18 }}>
                    <div className="vet-brevo-info-banner">
                      <span className="vet-brevo-info-icon">i</span>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 700, marginBottom: 4 }}>
                          K čemu slouží API klíče?
                        </div>
                        <div style={{ color: 'var(--vet-text-muted)' }}>
                          {applyCzechTypography(
                            'API klíče slouží výhradně k automatickému propojení Vetiva s jinými programy — například pro přímý import výsledků z laboratoře (Laboklin, Vetlab), napojení účetního programu (Pohoda, Abra) nebo online rezervační formulář na webu ordinace. Pro běžnou každodenní práci ve Vetivu žádný API klíč nepotřebujete.'
                          )}
                        </div>
                      </div>
                    </div>
                    <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>
                      Vaše API klíče
                    </h2>
                    <DataTable
                      rows={filteredApiKeys}
                      rowKey={(k) => k.id}
                      searchValue={keySearch}
                      onSearchChange={setKeySearch}
                      searchPlaceholder="Hledat API klíč podle názvu nebo prefixu…"
                      paginated
                      emptyText="Zatím nemáte vygenerovaný žádný API klíč. Klikněte na + Vygenerovat API klíč nahoře vpravo."
                      columns={[
                        {
                          key: 'prefix',
                          header: 'Hodnota klíče',
                          render: (k) => <code>{k.keyPrefix}</code>,
                        },
                        {
                          key: 'name',
                          header: 'Název klíče',
                          sortValue: (k) => k.name,
                          render: (k) => <strong>{k.name}</strong>,
                        },
                        {
                          key: 'status',
                          header: 'Stav',
                          render: (k) =>
                            k.status === 'active' ? (
                              <Badge tone="success">Aktivní</Badge>
                            ) : (
                              <Badge tone="neutral">Zrušeno</Badge>
                            ),
                        },
                        {
                          key: 'created',
                          header: 'Vytvořeno',
                          sortValue: (k) => k.createdAt,
                          render: (k) => formatDateTimeCz(k.createdAt),
                        },
                        {
                          key: 'actions',
                          header: 'Akce',
                          render: (k) =>
                            k.status === 'active' ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => handleRevokeApiKey(k.id)}
                              >
                                <Trash2 size={14} /> Zrušit
                              </Button>
                            ) : (
                              <span style={{ fontSize: 12.5, color: 'var(--vet-text-subtle)' }}>—</span>
                            ),
                        },
                      ]}
                    />
                  </div>
                )}

                {smtpTab === 'uskvbl' && (
                  <div style={{ marginTop: 24, display: 'grid', gap: 16, maxWidth: 680 }}>
                    <Card title="Registr veterinárních léčiv ÚSKVBL">
                      <p style={{ margin: '0 0 12px 0', fontSize: 14, color: 'var(--vet-text-muted)' }}>
                        Lokální synchronizovaná databáze veterinárních léčivých přípravků (2 269 přípravků)
                        pro okamžitou preskripci a hlídání ochranných lhůt bez nutnosti internetu.
                      </p>
                      <Badge tone="success">Aktivní offline databáze</Badge>
                    </Card>
                    <Card title="Fiskalizace EET 2.0 & Bankovní párování">
                      <p style={{ margin: '0 0 12px 0', fontSize: 14, color: 'var(--vet-text-muted)' }}>
                        Modul M04 automaticky generuje SPAYD QR kódy podle IBAN praxe a umožňuje párovat
                        příchozí platby podle variabilního symbolu.
                      </p>
                      <Badge tone={modules.M04 ? 'success' : 'neutral'}>
                        {modules.M04 ? 'Modul M04 zapnut' : 'Modul M04 vypnut'}
                      </Badge>
                    </Card>
                  </div>
                )}
              </div>
            )}

            {/* 8. AI ASISTENT (M11 – Aura AI control center archetype) */}
            {section === 'ai_control' && (
              <div>
                <div className="vet-brevo-page-header">
                  <div>
                    <h1 className="vet-brevo-page-h1">AI asistent</h1>
                    <p style={{ margin: '6px 0 0 0', fontSize: 14, color: 'var(--vet-text-muted)' }}>
                      Řízení volitelných AI funkcí pro hlasové diktování a úpravu klinických záznamů.
                    </p>
                  </div>
                </div>

                <div className="vet-brevo-info-banner">
                  <span className="vet-brevo-info-icon">
                    <Sparkles size={13} />
                  </span>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>
                      {modules.M11
                        ? 'Modul AI asistent je aktivní'
                        : 'Modul AI asistent je momentálně vypnutý'}
                    </div>
                    <div style={{ fontSize: 14, color: 'var(--vet-text-muted)', marginBottom: 12 }}>
                      {applyCzechTypography(
                        'Volitelný rozšiřující modul pro hlasové diktování návštěv, automatické strukturování SOAP zpráv, čtení vyfocených faktur a klinické souhrny. Data se nikdy neodesílají bez vědomí lékaře.'
                      )}
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => onToggleModule('M11')}>
                      {modules.M11 ? 'Vypnout AI asistenta' : 'Zapnout AI asistenta'}
                    </Button>
                  </div>
                </div>

                {/* BYOK: Vlastní Google Gemini API klíč praxe */}
                <div style={{ marginTop: 20, marginBottom: 24, maxWidth: 680 }}>
                  <Card
                    title="Vlastní Google Gemini API klíč (BYOK)"
                    subtitle="Napojte svůj vlastní účet Google AI Studio – veškerá AI spotřeba (čtení faktur z fotky, ÚSKVBL poradce, hlasové SOAP) jde přímo na účet ordinace."
                    actions={
                      <Badge tone={geminiKeyStatus.configured ? 'success' : 'neutral'}>
                        {geminiKeyStatus.configured
                          ? geminiKeyStatus.source === 'practice'
                            ? `Připojeno · ${geminiKeyStatus.maskedKey ?? 'klíč praxe'}`
                            : 'Připojeno (serverový klíč)'
                          : 'Nepřipojeno – lokální režim'}
                      </Badge>
                    }
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                      <div style={{ fontSize: 'var(--vet-font-size-sm)', color: 'var(--vet-text-muted)', lineHeight: 1.55 }}>
                        Klíč získáte zdarma během minuty v{' '}
                        <a
                          href="https://aistudio.google.com/apikey"
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: 'var(--vet-iris)', fontWeight: 600 }}
                        >
                          Google AI Studio (aistudio.google.com/apikey)
                        </a>
                        . Model <strong>Gemini 2.5 Flash</strong> nabízí štědrý bezplatný režim, který běžné veterinární praxi zpravidla plně postačí. Klíč se ukládá na server a do prohlížeče se již nikdy nezobrazí celý.
                      </div>

                      {(isAdmin || user.role === 'vet_doctor') && (
                        <>
                          <Field label="Google Gemini API klíč">
                            <Input
                              type="password"
                              autoComplete="off"
                              value={geminiKeyInput}
                              onChange={(e) => {
                                setGeminiKeyInput(e.target.value);
                                setGeminiTestResult(null);
                              }}
                              placeholder={
                                geminiKeyStatus.source === 'practice'
                                  ? `Uloženo (${geminiKeyStatus.maskedKey}) – vložte nový klíč pro přepsání…`
                                  : 'AIzaSy…'
                              }
                            />
                          </Field>

                          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                            <Button
                              size="sm"
                              disabled={saving || geminiKeyInput.trim().length < 20}
                              onClick={() => void handleSaveGeminiKey(geminiKeyInput.trim())}
                            >
                              Uložit klíč
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={geminiTesting || (!geminiKeyInput.trim() && !geminiKeyStatus.configured)}
                              onClick={() => void handleTestGeminiKey()}
                            >
                              {geminiTesting ? 'Testuji připojení…' : 'Otestovat připojení'}
                            </Button>
                            {geminiKeyStatus.source === 'practice' && (
                              <Button
                                size="sm"
                                variant="tertiary"
                                disabled={saving}
                                onClick={() => void handleSaveGeminiKey('')}
                              >
                                <Trash2 size={14} /> Odebrat klíč
                              </Button>
                            )}
                          </div>

                          {geminiTestResult && (
                            <div
                              style={{
                                padding: '10px 14px',
                                borderRadius: 10,
                                background: geminiTestResult.ok
                                  ? 'var(--vet-success-soft)'
                                  : 'var(--vet-danger-soft)',
                                color: geminiTestResult.ok
                                  ? 'var(--vet-success)'
                                  : 'var(--vet-danger)',
                                fontSize: 13.5,
                                fontWeight: 500,
                              }}
                            >
                              {geminiTestResult.text}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </Card>
                </div>

                <div className="vet-brevo-narrow-stack">
                  <Switch
                    checked={settings.aiDictationEnabled}
                    onChange={(val) => setSettings((prev) => ({ ...prev, aiDictationEnabled: val }))}
                    label="Povolit české hlasové diktování v poznámkách a návštěvách"
                  />
                  <Switch
                    checked={settings.aiSoapAutoStructure}
                    onChange={(val) => setSettings((prev) => ({ ...prev, aiSoapAutoStructure: val }))}
                    label="Automaticky strukturovat nadiktovaný text do SOAP zpráv"
                  />
                  <Switch
                    checked={settings.aiMaskSensitiveData}
                    onChange={(val) => setSettings((prev) => ({ ...prev, aiMaskSensitiveData: val }))}
                    label="Anonymizovat jména majitelů a kontakty před AI zpracováním"
                  />

                  <div>
                    <h3 className="vet-brevo-subsection-title">Tón klinického shrnutí</h3>
                    <div className="vet-brevo-radio-row">
                      {(
                        [
                          { id: 'clinical', label: 'Odborný klinický' },
                          { id: 'friendly', label: 'Srozumitelný pro majitele' },
                          { id: 'concise', label: 'Stručný heslovitý' },
                        ] as const
                      ).map((tone) => (
                        <label key={tone.id} className="vet-brevo-radio-label">
                          <input
                            type="radio"
                            name="aiTone"
                            checked={settings.aiTone === tone.id}
                            onChange={() => setSettings((prev) => ({ ...prev, aiTone: tone.id }))}
                          />
                          <span>{tone.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <Button
                      onClick={() =>
                        handleSavePreferences(
                          {
                            aiDictationEnabled: settings.aiDictationEnabled,
                            aiSoapAutoStructure: settings.aiSoapAutoStructure,
                            aiMaskSensitiveData: settings.aiMaskSensitiveData,
                            aiTone: settings.aiTone,
                          },
                          'Nastavení AI asistenta bylo uloženo.'
                        )
                      }
                    >
                      Uložit nastavení AI
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* 9. ZABEZPEČENÍ A ZÁLOHY */}
            {section === 'security' && (
              <div>
                <div className="vet-brevo-page-header" style={{ marginBottom: 16 }}>
                  <div>
                    <h1 className="vet-brevo-page-h1">Zabezpečení a zálohy</h1>
                    <p style={{ margin: '6px 0 0 0', fontSize: 14, color: 'var(--vet-text-muted)' }}>
                      Přihlášená zařízení, auditní záznam změn a export zálohy dat praxe.
                    </p>
                  </div>
                </div>

                <UnderlineTabs
                  activeId={isAdmin ? securityTab : securityTab === 'activity' ? 'sessions' : securityTab}
                  onChange={(id) => setSecurityTab(id as 'activity' | 'sessions' | 'audit' | 'backup')}
                  tabs={[
                    ...(isAdmin ? [{ id: 'activity', label: 'Aktivita uživatelů' }] : []),
                    { id: 'sessions', label: 'Aktivní relace', count: sessions.length },
                    { id: 'audit', label: 'Auditní log', count: auditLogs.length },
                    { id: 'backup', label: 'Záloha dat' },
                  ]}
                />

                {isAdmin && securityTab === 'activity' && (
                  <ActivityReportPanel api={api} users={teamUsers} />
                )}

                {(securityTab === 'sessions' || (!isAdmin && securityTab === 'activity')) && (
                  <div style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
                    <DataTable
                      rows={sessions}
                      rowKey={(s) => s.tokenPrefix}
                      columns={[
                        {
                          key: 'device',
                          header: 'Zařízení / štítek',
                          render: (s) => (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <strong>{s.deviceLabel}</strong>
                              {s.isCurrent && <Badge tone="success">Aktuální relace</Badge>}
                            </div>
                          ),
                        },
                        {
                          key: 'token',
                          header: 'Token',
                          render: (s) => <code>{s.tokenPrefix}</code>,
                        },
                        {
                          key: 'created',
                          header: 'Přihlášeno',
                          render: (s) => formatDateTimeCz(s.createdAt),
                        },
                        {
                          key: 'expires',
                          header: 'Platnost do',
                          render: (s) => formatDateTimeCz(s.expiresAt),
                        },
                      ]}
                    />

                    <div className="vet-brevo-danger-zone" style={{ maxWidth: 680 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}>
                        <ShieldCheck size={16} /> Vzdálené odhlášení všech zařízení
                      </div>
                      <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                        Jedním kliknutím ukončíte všechny aktivní relace tohoto účtu na telefonech, tabletech i v prohlížečích.
                      </div>
                      <div>
                        <button
                          type="button"
                          className="vet-brevo-danger-btn"
                          onClick={async () => {
                            await api.post('/api/v1/auth/revoke-all', {});
                            await onLogout();
                          }}
                        >
                          <ShieldAlert size={16} /> Odhlásit všechna zařízení
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {securityTab === 'audit' && (
                  <div style={{ marginTop: 24 }}>
                    <DataTable
                      rows={filteredAuditLogs}
                      rowKey={(a) => a.id}
                      searchValue={auditSearch}
                      onSearchChange={setAuditSearch}
                      searchPlaceholder="Hledat v auditním logu (uživatel, akce, popis)…"
                      paginated
                      columns={[
                        {
                          key: 'created',
                          header: 'Čas',
                          sortValue: (a) => a.createdAt,
                          render: (a) => formatDateTimeCz(a.createdAt),
                        },
                        {
                          key: 'actor',
                          header: 'Uživatel',
                          render: (a) => <strong>{a.actorName}</strong>,
                        },
                        {
                          key: 'action',
                          header: 'Akce',
                          render: (a) => (
                            <Badge tone="info">{ACTION_LABELS[a.action] ?? a.action}</Badge>
                          ),
                        },
                        {
                          key: 'summary',
                          header: 'Detail',
                          render: (a) => a.summary,
                        },
                      ]}
                    />
                  </div>
                )}

                {securityTab === 'backup' && (
                  <div style={{ marginTop: 24, maxWidth: 680 }}>
                    <Card
                      title="Export a offline záloha dat (Vetivo LITE)"
                      subtitle="Kompletní export dat v otevřených formátech bez závislosti na serveru i internetu."
                    >
                      <p style={{ marginTop: 0, color: 'var(--vet-text-muted)', fontSize: 14.5 }}>
                        {applyCzechTypography(
                          'Stáhněte si kdykoli kompletní data praxe v otevřeném formátu JSON nebo samostatný nouzový prohlížeč prohlizec.html, který funguje v notebooku i v terénu bez připojení.'
                        )}
                      </p>
                      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 18 }}>
                        <Button onClick={() => onDownloadBackup('html')}>
                          <Download size={16} /> Stáhnout prohlizec.html
                        </Button>
                        <Button variant="secondary" onClick={() => onDownloadBackup('json')}>
                          Stáhnout úplný export JSON
                        </Button>
                      </div>
                    </Card>
                  </div>
                )}
              </div>
            )}

            {/* 10. KARTOTÉKA A ORDINACE */}
            {section === 'clinic_workflow' && (
              <div>
                <div className="vet-brevo-page-header" style={{ marginBottom: 16 }}>
                  <div>
                    <h1 className="vet-brevo-page-h1">Kartotéka a ordinace</h1>
                    <p style={{ margin: '6px 0 0 0', fontSize: 14, color: 'var(--vet-text-muted)' }}>
                      Pracovní stavy návštěv, vlastní evidenční pole a šablony souhlasů majitelů (GDPR).
                    </p>
                  </div>
                </div>

                <UnderlineTabs
                  activeId={workflowTab}
                  onChange={(id) => setWorkflowTab(id as 'stages' | 'fields' | 'consents')}
                  tabs={[
                    { id: 'stages', label: 'Stavy návštěv', count: settings.kanbanStages.length },
                    { id: 'fields', label: 'Vlastní pole', count: settings.customAttributes.length },
                    { id: 'consents', label: 'GDPR souhlasy', count: settings.consentGroups.length },
                  ]}
                />

                {workflowTab === 'stages' && (
                  <div style={{ marginTop: 24, maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 16 }}>
                    <Card
                      title="Pracovní stavy návštěv"
                      subtitle="Určují kroky, kterými návštěva v systému prochází (od objednání přes vyšetření po uzavření)."
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        {settings.kanbanStages.map((st, idx) => (
                          <div
                            key={st.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 12,
                              padding: '10px 14px',
                              borderRadius: 10,
                              border: '1px solid var(--vet-border-subtle)',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                              <span
                                style={{
                                  width: 10,
                                  height: 10,
                                  borderRadius: 999,
                                  background: st.color,
                                }}
                              />
                              <strong>
                                {idx + 1}. {st.label}
                              </strong>
                            </div>
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                handleSavePreferences(
                                  {
                                    kanbanStages: settings.kanbanStages.filter((x) => x.id !== st.id),
                                  },
                                  'Stav návštěvy byl odebrán.'
                                )
                              }
                            >
                              <Trash2 size={14} /> Odebrat
                            </Button>
                          </div>
                        ))}

                        <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                          <Input
                            value={newStageLabel}
                            onChange={(e) => setNewStageLabel(e.target.value)}
                            placeholder="Název nového stavu (např. Čeká na platbu)…"
                          />
                          <Button
                            onClick={async () => {
                              if (!newStageLabel.trim()) return;
                              const next = [
                                ...settings.kanbanStages,
                                {
                                  id: `stage_${Date.now()}`,
                                  label: newStageLabel.trim(),
                                  color: '#009260',
                                },
                              ];
                              setNewStageLabel('');
                              await handleSavePreferences(
                                { kanbanStages: next },
                                'Nový stav návštěvy byl přidán.'
                              );
                            }}
                          >
                            <Plus size={16} /> Přidat stav
                          </Button>
                        </div>
                      </div>
                    </Card>
                  </div>
                )}

                {workflowTab === 'fields' && (
                  <div style={{ marginTop: 24, maxWidth: 820, display: 'flex', flexDirection: 'column', gap: 20 }}>
                    <Card title="Přidat vlastní evidenční pole">
                      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                        <div style={{ flex: 2, minWidth: 200 }}>
                          <Field label="Název nového pole">
                            <Input
                              value={newAttrLabel}
                              onChange={(e) => setNewAttrLabel(e.target.value)}
                              placeholder="Např. Číslo pojistné smlouvy"
                            />
                          </Field>
                        </div>
                        <div style={{ flex: 1, minWidth: 150 }}>
                          <Field label="Kde se zobrazuje">
                            <Select
                              value={newAttrEntity}
                              onChange={(e) => setNewAttrEntity(e.target.value as any)}
                            >
                              <option value="patient">Karta pacienta</option>
                              <option value="client">Karta majitele</option>
                              <option value="visit">Klinická návštěva</option>
                            </Select>
                          </Field>
                        </div>
                        <div style={{ flex: 1, minWidth: 130 }}>
                          <Field label="Typ hodnoty">
                            <Select
                              value={newAttrType}
                              onChange={(e) => setNewAttrType(e.target.value as any)}
                            >
                              <option value="text">Text</option>
                              <option value="number">Číslo</option>
                              <option value="date">Datum</option>
                              <option value="boolean">Ano/Ne</option>
                            </Select>
                          </Field>
                        </div>
                        <Button
                          onClick={async () => {
                            if (!newAttrLabel.trim()) return;
                            const next = [
                              ...settings.customAttributes,
                              {
                                id: `attr_${Date.now()}`,
                                entity: newAttrEntity,
                                label: newAttrLabel.trim(),
                                type: newAttrType,
                              },
                            ];
                            setNewAttrLabel('');
                            await handleSavePreferences(
                              { customAttributes: next },
                              'Vlastní pole bylo přidáno.'
                            );
                          }}
                        >
                          <Plus size={16} /> Přidat pole
                        </Button>
                      </div>
                    </Card>

                    <DataTable
                      rows={settings.customAttributes}
                      rowKey={(a) => a.id}
                      columns={[
                        { key: 'label', header: 'Název pole', render: (a) => <strong>{a.label}</strong> },
                        {
                          key: 'entity',
                          header: 'Kde se zobrazuje',
                          render: (a) =>
                            a.entity === 'patient'
                              ? 'Karta pacienta'
                              : a.entity === 'client'
                                ? 'Karta majitele'
                                : 'Návštěva',
                        },
                        {
                          key: 'type',
                          header: 'Typ hodnoty',
                          render: (a) =>
                            a.type === 'text'
                              ? 'Text'
                              : a.type === 'number'
                                ? 'Číslo'
                                : a.type === 'date'
                                  ? 'Datum'
                                  : 'Ano/Ne',
                        },
                        {
                          key: 'del',
                          header: 'Akce',
                          render: (a) => (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                handleSavePreferences(
                                  {
                                    customAttributes: settings.customAttributes.filter(
                                      (x) => x.id !== a.id
                                    ),
                                  },
                                  'Vlastní pole bylo odstraněno.'
                                )
                              }
                            >
                              <Trash2 size={14} /> Odebrat
                            </Button>
                          ),
                        },
                      ]}
                    />
                  </div>
                )}

                {workflowTab === 'consents' && (
                  <div style={{ marginTop: 24, maxWidth: 820 }}>
                    <Card
                      title="Skupiny souhlasů majitelů (GDPR)"
                      subtitle="Upravujte názvy, povinnost, dobu uchování i plné právní znění souhlasů pro majitele."
                      actions={
                        isAdmin ? (
                          <Button size="sm" onClick={() => openConsentDrawer()}>
                            <Plus size={15} /> Nový souhlas
                          </Button>
                        ) : undefined
                      }
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                        {settings.consentGroups.map((g) => {
                          const defaultMatch = DEFAULT_PRACTICE_SETTINGS.consentGroups.find(
                            (d) => d.id === g.id
                          );
                          const effectiveText = g.text ?? defaultMatch?.text ?? '';
                          const effectiveVersion = g.version ?? defaultMatch?.version ?? '1.0';
                          const effectiveYears = g.retentionYears ?? defaultMatch?.retentionYears ?? 5;
                          return (
                            <div
                              key={g.id}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'flex-start',
                                gap: 16,
                                padding: '14px 16px',
                                border: '1px solid var(--vet-border-subtle)',
                                borderRadius: 12,
                                background: 'var(--vet-surface)',
                              }}
                            >
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 8,
                                    flexWrap: 'wrap',
                                  }}
                                >
                                  <strong style={{ fontSize: 15.5 }}>{g.name}</strong>
                                  <Badge tone={g.required ? 'info' : 'neutral'}>
                                    {g.required ? 'Povinný' : 'Volitelný'}
                                  </Badge>
                                  <span style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                                    Verze {effectiveVersion} · Uchování {effectiveYears}{' '}
                                    {effectiveYears === 1 ? 'rok' : effectiveYears < 5 ? 'roky' : 'let'}
                                  </span>
                                </div>
                                {effectiveText && (
                                  <div
                                    style={{
                                      marginTop: 6,
                                      fontSize: 13.5,
                                      lineHeight: 1.5,
                                      color: 'var(--vet-text-muted)',
                                    }}
                                  >
                                    {applyCzechTypography(effectiveText)}
                                  </div>
                                )}
                              </div>
                              <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() => openConsentDrawer(g)}
                                >
                                  <Pencil size={14} /> Upravit
                                </Button>
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() =>
                                    handleSavePreferences(
                                      {
                                        consentGroups: settings.consentGroups.filter(
                                          (x) => x.id !== g.id
                                        ),
                                      },
                                      'Skupina souhlasů byla odstraněna.'
                                    )
                                  }
                                >
                                  <Trash2 size={14} /> Odebrat
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                        {settings.consentGroups.length === 0 && (
                          <div style={{ fontSize: 14, color: 'var(--vet-text-muted)', padding: '8px 0' }}>
                            Zatím nejsou nastaveny žádné GDPR souhlasy. Klikněte na „Nový souhlas“.
                          </div>
                        )}
                      </div>
                    </Card>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Drawer: Nastavit nové heslo uživateli (správce) */}
      <SlideoutDrawer
        open={Boolean(resetPwdUser)}
        eyebrow="Správa uživatelů"
        title={resetPwdUser ? `Nové heslo · ${resetPwdUser.fullName}` : 'Nastavit nové heslo'}
        subtitle={resetPwdUser?.email}
        width={480}
        onClose={() => {
          setResetPwdUser(null);
          setResetPwdValue('');
          setResetPwdCopied(false);
        }}
        footer={
          <>
            <Button
              variant="tertiary"
              onClick={() => {
                setResetPwdUser(null);
                setResetPwdValue('');
                setResetPwdCopied(false);
              }}
            >
              Zrušit
            </Button>
            <Button
              type="submit"
              form="vet-admin-reset-pwd-form"
              disabled={saving || resetPwdValue.length < 8}
            >
              Nastavit nové heslo
            </Button>
          </>
        }
      >
        <form
          id="vet-admin-reset-pwd-form"
          onSubmit={handleAdminResetPassword}
          style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
        >
          <div style={{ fontSize: 'var(--vet-font-size-sm)', color: 'var(--vet-text-muted)', lineHeight: 1.5 }}>
            Původní heslo je z bezpečnostních důvodů uloženo nevratně šifrované (hash). Zde můžete
            uživateli nastavit nové heslo a případně si ho rovnou zkopírovat pro předání.
          </div>

          <Field label="Nové heslo (min. 8 znaků)" required>
            <Input
              type="text"
              value={resetPwdValue}
              onChange={(e) => {
                setResetPwdValue(e.target.value);
                setResetPwdCopied(false);
              }}
              placeholder="Zadejte nové heslo nebo vygenerujte…"
              minLength={8}
              required
            />
          </Field>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button type="button" size="sm" variant="secondary" onClick={generateStrongPassword}>
              Vygenerovat silné heslo
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={!resetPwdValue}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(resetPwdValue);
                  setResetPwdCopied(true);
                } catch {
                  // ignore clipboard error
                }
              }}
            >
              <Copy size={14} /> {resetPwdCopied ? 'Zkopírováno' : 'Zkopírovat heslo'}
            </Button>
          </div>
        </form>
      </SlideoutDrawer>

      {/* Drawer: Upravit / Nový GDPR souhlas */}
      <SlideoutDrawer
        open={consentDrawerOpen}
        title={editingConsentId ? 'Upravit GDPR souhlas' : 'Nový GDPR souhlas'}
        subtitle="Nastavte název, povinnost, verzi a přesné právní znění souhlasu."
        onClose={() => setConsentDrawerOpen(false)}
        width={560}
        footer={
          <>
            <Button variant="tertiary" onClick={() => setConsentDrawerOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="vet-gdpr-consent-form" disabled={saving}>
              {editingConsentId ? 'Uložit změny' : 'Přidat souhlas'}
            </Button>
          </>
        }
      >
        <form
          id="vet-gdpr-consent-form"
          onSubmit={handleSaveConsent}
          style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
        >
          <Field label="Název souhlasu" required>
            <Input
              value={consentName}
              onChange={(e) => setConsentName(e.target.value)}
              placeholder="Např. Souhlas se zpracováním údajů pro veterinární péči"
              required
            />
          </Field>

          <Switch
            checked={consentRequired}
            onChange={setConsentRequired}
            label="Povinný souhlas (vyžadován před ošetřením / evidencí)"
          />

          <div className="vet-form-row">
            <Field label="Verze textu">
              <Input
                value={consentVersion}
                onChange={(e) => setConsentVersion(e.target.value)}
                placeholder="1.0"
              />
            </Field>
            <Field label="Doba uchování (roky)">
              <Input
                type="number"
                min={0}
                max={50}
                value={consentRetentionYears}
                onChange={(e) => setConsentRetentionYears(e.target.value)}
              />
            </Field>
          </div>

          <Field label="Plné znění souhlasu pro majitele">
            <Textarea
              value={consentText}
              onChange={(e) => setConsentText(e.target.value)}
              rows={7}
              placeholder="Zadejte plné právní znění souhlasu, které se zobrazí majiteli při podpisu nebo v klientském portálu…"
            />
          </Field>
        </form>
      </SlideoutDrawer>

      {/* Drawer: Vygenerovat API klíč */}
      <SlideoutDrawer
        open={keyDrawerOpen}
        title="Vygenerovat nový API klíč"
        onClose={() => setKeyDrawerOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setKeyDrawerOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="vet-create-key-form" disabled={saving}>
              Vygenerovat klíč
            </Button>
          </>
        }
      >
        <form id="vet-create-key-form" onSubmit={handleCreateApiKey}>
          <Field label="Název integrace / klíče" required>
            <Input
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="Např. Laboratoř LabVet nebo Portál"
              required
            />
          </Field>
        </form>
      </SlideoutDrawer>

      {/* Drawer: Přidat člena týmu */}
      <SlideoutDrawer
        open={userDrawerOpen}
        title="Přidat uživatele praxe"
        onClose={() => setUserDrawerOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setUserDrawerOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="vet-create-user-form" disabled={saving}>
              Vytvořit účet
            </Button>
          </>
        }
      >
        <form
          id="vet-create-user-form"
          onSubmit={handleCreateUser}
          style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
        >
          <Field label="Jméno a příjmení" required>
            <Input
              value={newUserFullName}
              onChange={(e) => setNewUserFullName(e.target.value)}
              placeholder="MVDr. Petr Svoboda"
              required
            />
          </Field>
          <Field label="Přihlašovací e-mail" required>
            <Input
              type="email"
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
              placeholder="svoboda@vetivo.cz"
              required
            />
          </Field>
          <Field label="Role v praxi" required>
            <Select
              value={newUserRole}
              onChange={(e) => setNewUserRole(e.target.value as any)}
            >
              <option value="vet_doctor">Veterinární lékař</option>
              <option value="practice_admin">Správce systému</option>
              <option value="vet_admin">Veterinární lékař + správce</option>
              <option value="assistant">Veterinární sestra / asistent</option>
              <option value="accountant_readonly">Účetní (pouze čtení)</option>
            </Select>
          </Field>
          <Field label="Počáteční heslo (min. 8 znaků)" required>
            <Input
              type="password"
              value={newUserPassword}
              onChange={(e) => setNewUserPassword(e.target.value)}
              minLength={8}
              required
            />
          </Field>
        </form>
      </SlideoutDrawer>

      {/* Drawer: Přidat / upravit provozovnu / výjezdní vůz */}
      <SlideoutDrawer
        open={locDrawerOpen}
        title={editingLocId ? 'Upravit provozovnu nebo výjezdní vůz' : 'Přidat provozovnu nebo výjezdní vůz'}
        onClose={() => {
          setLocDrawerOpen(false);
          setEditingLocId(null);
        }}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                setLocDrawerOpen(false);
                setEditingLocId(null);
              }}
            >
              Zrušit
            </Button>
            <Button type="submit" form="vet-create-loc-form" disabled={saving}>
              {editingLocId ? 'Uložit změny' : 'Uložit provozovnu'}
            </Button>
          </>
        }
      >
        <form
          id="vet-create-loc-form"
          onSubmit={handleSaveLocation}
          style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
        >
          <Field label="Název provozovny / vozu" required>
            <Input
              value={newLocName}
              onChange={(e) => setNewLocName(e.target.value)}
              placeholder="Např. Výjezdní auto Škoda Octavia #2"
              required
            />
          </Field>
          <Field label="Typ pracoviště" required>
            <Select
              value={newLocType}
              onChange={(e) => setNewLocType(e.target.value)}
              allowCreate
              clearable
              searchable
              listKey="vetivo-location-types"
              createLabel="Přidat"
              searchPlaceholder="Vyhledat nebo přidat typ pracoviště…"
            >
              <option value="clinic">Kamenná ordinace</option>
              <option value="mobile_van">Mobilní ordinace</option>
            </Select>
          </Field>
          <Field label="Adresa nebo výchozí stanoviště">
            <Input
              value={newLocAddress}
              onChange={(e) => setNewLocAddress(e.target.value)}
              placeholder="Např. Benešov – střed"
            />
          </Field>
        </form>
      </SlideoutDrawer>

      {/* Drawer: Změnit nebo přidat sazbu DPH */}
      <SlideoutDrawer
        open={vatDrawerOpen}
        title={
          vatDrawerMode === 'change'
            ? `Změnit sazbu: ${VAT_CATEGORY_LABELS[vatCategory] ?? vatCategory}`
            : 'Přidat další sazbu DPH'
        }
        onClose={() => setVatDrawerOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setVatDrawerOpen(false)}>
              Zrušit
            </Button>
            <Button type="submit" form="vet-vat-rate-form" disabled={saving}>
              {vatDrawerMode === 'change' ? 'Naplánovat změnu' : 'Přidat sazbu'}
            </Button>
          </>
        }
      >
        <form
          id="vet-vat-rate-form"
          onSubmit={handleSaveVatRate}
          style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
        >
          {vatDrawerMode === 'add' && (
            <Field label="Název kategorie sazby" required>
              <Input
                value={vatCategory}
                onChange={(e) => setVatCategory(e.target.value)}
                placeholder="Např. Druhá snížená sazba"
                required
              />
            </Field>
          )}
          <Field label="Nová výše sazby (%)" required>
            <Input
              type="number"
              min={0}
              max={99}
              step="0.5"
              value={newVatRate}
              onChange={(e) => setNewVatRate(e.target.value)}
              required
            />
          </Field>
          <Field
            label="Platná od data"
            required
            hint="V tento den se automaticky aktivuje nová výše a dosavadní sazba v této kategorii se přesune do historie."
          >
            <Input
              type="date"
              value={newVatValidFrom}
              onChange={(e) => setNewVatValidFrom(e.target.value)}
              required
            />
          </Field>
          <Field label="Použití / popis (volitelné)">
            <Input
              value={newVatLabel}
              onChange={(e) => setNewVatLabel(e.target.value)}
              placeholder="Např. Základní sazba (veterinární výkony a služby)"
            />
          </Field>
        </form>
      </SlideoutDrawer>
    </div>
  );
};
