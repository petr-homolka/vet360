import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  Check,
  Coins,
  Copy,
  Download,
  FileText,
  Kanban,
  Mail,
  Pencil,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  Users,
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
  Badge,
  Button,
  Card,
  createApiClient,
  DataTable,
  Field,
  Input,
  Select,
  SlideoutDrawer,
  Switch,
  UnderlineTabs,
} from '@vet360/ui';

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
  | 'general'
  | 'localization'
  | 'users'
  | 'locations'
  | 'billing'
  | 'modules'
  | 'smtp_api'
  | 'ai_control'
  | 'security'
  | 'backup'
  | 'custom_fields'
  | 'crm_clients'
  | 'crm_visits';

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

interface SettingsPayload {
  practice?: Practice;
  user?: User;
  settings: PracticeSettings;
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
  const [billingTab, setBillingTab] = useState<'bank' | 'vat'>('bank');
  const [smtpTab, setSmtpTab] = useState<'smtp' | 'keys' | 'uskvbl'>('smtp');
  const [securityTab, setSecurityTab] = useState<'2fa' | 'sessions' | 'audit'>('2fa');

  const [visitsDrilldown, setVisitsDrilldown] = useState<
    null | 'notifications' | 'stages' | 'attributes' | 'currency'
  >(null);
  const [clientsDrilldown, setClientsDrilldown] = useState<
    null | 'attributes' | 'consents' | 'reminders'
  >(null);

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

  // Time-versioned VAT rate schedule builder
  const [newVatRate, setNewVatRate] = useState('21');
  const [newVatValidFrom, setNewVatValidFrom] = useState(() => new Date().toISOString().slice(0, 10));
  const [newVatLabel, setNewVatLabel] = useState('Nová sazba DPH');

  // Custom field & stage builders
  const [newAttrLabel, setNewAttrLabel] = useState('');
  const [newAttrEntity, setNewAttrEntity] = useState<'patient' | 'client' | 'visit'>('patient');
  const [newAttrType, setNewAttrType] = useState<'text' | 'number' | 'date' | 'boolean'>('text');

  const [newStageLabel, setNewStageLabel] = useState('');
  const [newConsentName, setNewConsentName] = useState('');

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
    setVisitsDrilldown(null);
    setClientsDrilldown(null);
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

  const handleAddVatRate = async (e: React.FormEvent) => {
    e.preventDefault();
    const rateNum = Number(newVatRate);
    if (!Number.isFinite(rateNum) || rateNum < 0 || rateNum > 99 || !/^\d{4}-\d{2}-\d{2}$/.test(newVatValidFrom)) {
      setErrorMsg('Zadejte platnou sazbu DPH (0–99 %) a datum platnosti (RRRR-MM-DD).');
      return;
    }
    const baseList = Array.isArray(settings.vatRateSchedule) && settings.vatRateSchedule.length > 0
      ? settings.vatRateSchedule
      : [{ id: 'vat_2024_21', rate: settings.defaultVatRate, validFrom: '2024-01-01', label: 'Základní sazba DPH' }];
    const nextSchedule = [
      ...baseList.filter((x) => x.validFrom !== newVatValidFrom),
      {
        id: `vat_${Date.now()}`,
        rate: rateNum,
        validFrom: newVatValidFrom,
        label: newVatLabel.trim() || `Sazba ${rateNum} %`,
      },
    ].sort((a, b) => a.validFrom.localeCompare(b.validFrom));
    const resolved = resolveActiveVatRate(nextSchedule, rateNum);
    await handleSavePreferences(
      { vatRateSchedule: nextSchedule, defaultVatRate: resolved.activeRate },
      `Sazba DPH ${rateNum} % od ${newVatValidFrom} byla uložena.`
    );
  };

  const handleDeleteVatRate = async (id: string) => {
    const baseList = settings.vatRateSchedule ?? [];
    if (baseList.length <= 1) return;
    const nextSchedule = baseList.filter((x) => x.id !== id);
    const resolved = resolveActiveVatRate(nextSchedule, 21);
    await handleSavePreferences(
      { vatRateSchedule: nextSchedule, defaultVatRate: resolved.activeRate },
      'Sazba DPH byla odstraněna.'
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
      group: 'Osobní nastavení',
      items: [
        { id: 'profile', label: 'Profil' },
        { id: 'general', label: 'Obecné' },
        { id: 'localization', label: 'Jazyk a lokalizace' },
      ],
    },
    {
      group: 'Nastavení organizace',
      items: [
        { id: 'users', label: 'Uživatelé a role' },
        { id: 'locations', label: 'Provozovny a pracoviště' },
        { id: 'billing', label: 'Fakturace, banky a DPH' },
        { id: 'modules', label: 'Moduly praxe' },
        { id: 'smtp_api', label: 'SMTP, API & Integrace' },
        { id: 'ai_control', label: 'AI asistent (M11)' },
        { id: 'security', label: 'Zabezpečení a relace' },
      ],
    },
    {
      group: 'Správa dat',
      items: [
        { id: 'backup', label: 'Záloha & Vetivo LITE' },
        { id: 'custom_fields', label: 'Vlastní pole a šablony' },
      ],
    },
    {
      group: 'Klinika & CRM',
      items: [
        { id: 'crm_clients', label: 'Klienti a kartotéka' },
        { id: 'crm_visits', label: 'Návštěvy a Kanban' },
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

            {/* 2. OBECNÉ (/settings/advanced archetype) */}
            {section === 'general' && (
              <div>
                <div className="vet-brevo-section-divider-header">
                  <h2>Obecné</h2>
                </div>

                <div className="vet-brevo-narrow-stack">
                  <div>
                    <h3 className="vet-brevo-subsection-title">Datum a čas</h3>
                    <div style={{ maxWidth: 320 }}>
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
                    <h3 className="vet-brevo-subsection-title">Notifikace</h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <label className="vet-brevo-checkbox-row">
                        <input
                          type="checkbox"
                          checked={!settings.notifyActivity}
                          onChange={(e) =>
                            setSettings((prev) => ({ ...prev, notifyActivity: !e.target.checked }))
                          }
                        />
                        <span>Pozastavit informační notifikace o běžné aktivitě v aplikaci</span>
                      </label>
                      <label className="vet-brevo-checkbox-row">
                        <input
                          type="checkbox"
                          checked={settings.notifyLowStock}
                          onChange={(e) =>
                            setSettings((prev) => ({ ...prev, notifyLowStock: e.target.checked }))
                          }
                        />
                        <span>
                          Upozornit e-mailem při poklesu zásoby léčiva pod stanovený limit (
                          {settings.lowStockThreshold} ks)
                        </span>
                      </label>
                    </div>
                  </div>

                  <div>
                    <h3 className="vet-brevo-subsection-title">Vaše faktury</h3>
                    <label className="vet-brevo-checkbox-row">
                      <input
                        type="checkbox"
                        checked={settings.emailInvoices}
                        onChange={(e) =>
                          setSettings((prev) => ({ ...prev, emailInvoices: e.target.checked }))
                        }
                      />
                      <span>Zasílat kopie vystavených dokladů a měsíční souhrn e-mailem</span>
                    </label>
                  </div>

                  <div>
                    <Button
                      onClick={() =>
                        handleSavePreferences(
                          {
                            timezone: settings.timezone,
                            timeFormat: settings.timeFormat,
                            dateFormat: settings.dateFormat,
                            notifyActivity: settings.notifyActivity,
                            notifyLowStock: settings.notifyLowStock,
                            emailInvoices: settings.emailInvoices,
                          },
                          'Obecné předvolby byly uloženy.'
                        )
                      }
                      disabled={saving}
                    >
                      Uložit
                    </Button>
                  </div>

                  <div className="vet-brevo-danger-zone">
                    <h3 className="vet-brevo-subsection-title" style={{ marginBottom: 2 }}>
                      Krizové zabezpečení relací
                    </h3>
                    <button
                      type="button"
                      className="vet-brevo-danger-btn"
                      onClick={async () => {
                        await api.post('/api/v1/auth/revoke-all', {});
                        await onLogout();
                      }}
                    >
                      <ShieldAlert size={16} /> Vzdáleně odhlásit všechna zařízení
                    </button>
                    <div style={{ fontSize: 13, color: 'var(--vet-text-muted)' }}>
                      Okamžitě zneplatní přihlášení na ztraceném terénním telefonu, tabletu i prohlížeči.
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 3. JAZYK A LOKALIZACE (/settings/localization archetype) */}
            {section === 'localization' && (
              <div>
                <div className="vet-brevo-section-divider-header">
                  <h2>Jazyk a lokalizace</h2>
                </div>
                <div className="vet-brevo-narrow-stack">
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

                  <div>
                    <h3 className="vet-brevo-subsection-title">Měna dokladů a ceníku</h3>
                    <div className="vet-brevo-radio-row">
                      {(['CZK', 'EUR'] as const).map((cur) => (
                        <label key={cur} className="vet-brevo-radio-label">
                          <input
                            type="radio"
                            name="currency"
                            checked={settings.currency === cur}
                            onChange={() => setSettings((prev) => ({ ...prev, currency: cur }))}
                          />
                          <span>{cur === 'CZK' ? 'CZK – Česká koruna (Kč)' : 'EUR – Euro (€)'}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="vet-brevo-subsection-title">Aktuálně platná sazba DPH</h3>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                      <Badge tone="success">Aktivní: {vatResolved.activeRate} %</Badge>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setBillingTab('vat');
                          navigateSection('billing');
                        }}
                      >
                        Spravovat sazby DPH a datum platnosti →
                      </Button>
                    </div>
                  </div>

                  <div>
                    <Button
                      onClick={() =>
                        handleSavePreferences(
                          {
                            language: settings.language,
                            currency: settings.currency,
                          },
                          'Lokalizace a měna byly uloženy.'
                        )
                      }
                      disabled={saving}
                    >
                      Uložit lokalizaci
                    </Button>
                  </div>
                </div>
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
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  disabled={saving}
                                  onClick={() => handleDeactivateUser(u)}
                                >
                                  <Trash2 size={14} /> Deaktivovat
                                </Button>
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
                      Bankovní účet pro SPAYD QR platby, splatnost faktur, měna a plánování změn sazeb DPH.
                    </p>
                  </div>
                  <Badge tone="success">Aktivní DPH: {vatResolved.activeRate} %</Badge>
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
                    <Switch
                      checked={practiceVatPayer}
                      onChange={(v) => {
                        if (isAdmin) setPracticeVatPayer(v);
                      }}
                      label="Praxe je plátcem DPH"
                    />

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
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 24, marginTop: 24 }}>
                    <DataTable
                      rows={vatResolved.entries}
                      rowKey={(v) => v.id}
                      columns={[
                        {
                          key: 'rate',
                          header: 'Sazba DPH',
                          numeric: true,
                          render: (v) => <strong className="tabular-nums">{v.rate} %</strong>,
                        },
                        {
                          key: 'label',
                          header: 'Popisek',
                          render: (v) => v.label || 'Sazba DPH',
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
                              <Badge tone="neutral">Neaktivní (historická)</Badge>
                            ),
                        },
                        ...(isAdmin
                          ? [
                              {
                                key: 'del',
                                header: 'Akce',
                                render: (v: { id: string }) =>
                                  vatResolved.entries.length > 1 ? (
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      disabled={saving}
                                      onClick={() => handleDeleteVatRate(v.id)}
                                    >
                                      <Trash2 size={14} /> Smazat
                                    </Button>
                                  ) : (
                                    <span style={{ color: 'var(--vet-text-muted)' }}>Výchozí</span>
                                  ),
                              },
                            ]
                          : []),
                      ]}
                    />

                    {isAdmin && (
                      <Card
                        title="Naplánovat novou sazbu DPH"
                        subtitle="Jakmile nastane zvolené datum, nová sazba se automaticky aktivuje a předchozí se označí jako neaktivní."
                      >
                        <form
                          onSubmit={handleAddVatRate}
                          style={{
                            display: 'flex',
                            gap: 12,
                            flexWrap: 'wrap',
                            alignItems: 'flex-end',
                          }}
                        >
                          <div style={{ width: 140 }}>
                            <Field label="Nová sazba (%)">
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
                          </div>
                          <div style={{ width: 190 }}>
                            <Field label="Platná od data">
                              <Input
                                type="date"
                                value={newVatValidFrom}
                                onChange={(e) => setNewVatValidFrom(e.target.value)}
                                required
                              />
                            </Field>
                          </div>
                          <div style={{ flex: 1, minWidth: 220 }}>
                            <Field label="Popisek (volitelné)">
                              <Input
                                value={newVatLabel}
                                onChange={(e) => setNewVatLabel(e.target.value)}
                                placeholder="Např. Základní sazba DPH 2027"
                              />
                            </Field>
                          </div>
                          <Button type="submit" disabled={saving}>
                            <Plus size={16} /> Naplánovat sazbu
                          </Button>
                        </form>
                      </Card>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 6. MODULY PRAXE */}
            {section === 'modules' && (
              <div>
                <div className="vet-brevo-page-header">
                  <div>
                    <h1 className="vet-brevo-page-h1">Stavebnice modulů praxe</h1>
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
                          <Badge tone="neutral">Vypnuto</Badge>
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
                  <h1 className="vet-brevo-page-h1">SMTP, API & Integrace</h1>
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
                  <div style={{ marginTop: 24 }}>
                    <Card
                      title="Nastavení odchozího SMTP serveru"
                      subtitle="Slouží pro odesílání lékařských zpráv, faktur a upomínek očkování majitelům z vaší vlastní domény (pro Webglobe: smtp.vetivo.cz, port 587 STARTTLS)."
                    >
                      <div style={{ maxWidth: 520, display: 'flex', flexDirection: 'column', gap: 16 }}>
                        <Field label="SMTP hostitel">
                          <Input
                            value={settings.smtpHost}
                            onChange={(e) => setSettings((prev) => ({ ...prev, smtpHost: e.target.value }))}
                            placeholder="smtp.vetivo.cz"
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
                                  smtpPort: Number(e.target.value) || 587,
                                }))
                              }
                            />
                          </Field>
                          <Field label="Šifrování">
                            <Select
                              value={settings.smtpEncryption ?? 'tls'}
                              onChange={(e) =>
                                setSettings((prev) => ({
                                  ...prev,
                                  smtpEncryption: e.target.value as 'tls' | 'ssl' | 'none',
                                }))
                              }
                            >
                              <option value="tls">STARTTLS (port 587)</option>
                              <option value="ssl">SSL/TLS (port 465)</option>
                              <option value="none">Bez šifrování</option>
                            </Select>
                          </Field>
                        </div>
                        <Field label="Přihlašovací jméno / e-mail odesílatele (SMTP login)">
                          <Input
                            type="email"
                            value={settings.smtpLogin}
                            onChange={(e) => setSettings((prev) => ({ ...prev, smtpLogin: e.target.value }))}
                            placeholder="info@vetivo.cz"
                          />
                        </Field>
                        <Field label="Zobrazované jméno odesílatele">
                          <Input
                            value={settings.smtpFromName}
                            onChange={(e) =>
                              setSettings((prev) => ({ ...prev, smtpFromName: e.target.value }))
                            }
                            placeholder="Vetivo Ordinace"
                          />
                        </Field>
                        <div>
                          <Button
                            disabled={saving}
                            onClick={() =>
                              handleSavePreferences(
                                {
                                  smtpHost: settings.smtpHost,
                                  smtpPort: settings.smtpPort,
                                  smtpEncryption: settings.smtpEncryption ?? 'tls',
                                  smtpLogin: settings.smtpLogin,
                                  smtpFromName: settings.smtpFromName,
                                },
                                'SMTP nastavení bylo uloženo.'
                              )
                            }
                          >
                            Uložit SMTP
                          </Button>
                        </div>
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
                    <h1 className="vet-brevo-page-h1">AI asistent (M11)</h1>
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
                        ? 'Placený modul AI terénní kopilot (M11 – Pro AI) je aktivní'
                        : 'Placený modul AI terénní kopilot (M11 – Pro AI) není v základním tarifu'}
                    </div>
                    <div style={{ fontSize: 14, color: 'var(--vet-text-muted)', marginBottom: 12 }}>
                      {applyCzechTypography(
                        'Doplňková placená služba (balíček Pro AI / +290 Kč měsíčně): jedním diktátem zapíše návštěvu podle GPS i majitele, naplánuje kalendář, otevře dokumenty a pohlídá lékové kontraindikace. Nikdy neodesílá data bez vědomí lékařky.'
                      )}
                    </div>
                    <Button size="sm" variant="secondary" onClick={() => onToggleModule('M11')}>
                      {modules.M11 ? 'Vypnout modul M11' : 'Aktivovat placený modul M11'}
                    </Button>
                  </div>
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

            {/* 9. ZABEZPEČENÍ A RELACE (/security/two-factor-authentication archetype) */}
            {section === 'security' && (
              <div>
                <div className="vet-brevo-page-header">
                  <h1 className="vet-brevo-page-h1">Zabezpečení</h1>
                </div>

                <UnderlineTabs
                  activeId={securityTab}
                  onChange={(id) => setSecurityTab(id as '2fa' | 'sessions' | 'audit')}
                  tabs={[
                    { id: '2fa', label: 'Dvoufázové ověření' },
                    { id: 'sessions', label: 'Aktivní relace', count: sessions.length },
                    { id: 'audit', label: 'Auditní log', count: auditLogs.length },
                  ]}
                />

                {securityTab === '2fa' && (
                  <div style={{ marginTop: 24, maxWidth: 680 }}>
                    <div className="vet-brevo-info-banner">
                      <span className="vet-brevo-info-icon">
                        <ShieldCheck size={14} />
                      </span>
                      <div>
                        <div style={{ fontWeight: 700, marginBottom: 4 }}>
                          Ochrana přístupu a vzdálené zneplatnění tokenů
                        </div>
                        <div style={{ fontSize: 14, color: 'var(--vet-text-muted)' }}>
                          Všechny relace jsou chráněny náhodným kryptografickým tokenem v databázi praxe s
                          možností okamžitého odhlášení všech zařízení při ztrátě terénního telefonu nebo tabletu.
                        </div>
                      </div>
                    </div>
                    <Card title="Vzdálené odhlášení všech zařízení">
                      <p style={{ margin: '0 0 14px 0', fontSize: 14, color: 'var(--vet-text-muted)' }}>
                        Jedním kliknutím ukončíte všechny aktivní relace tohoto účtu na všech zařízeních.
                      </p>
                      <button
                        type="button"
                        className="vet-brevo-danger-btn"
                        onClick={async () => {
                          await api.post('/api/v1/auth/revoke-all', {});
                          await onLogout();
                        }}
                      >
                        <ShieldAlert size={16} /> Vzdáleně odhlásit všechna zařízení
                      </button>
                    </Card>
                  </div>
                )}

                {securityTab === 'sessions' && (
                  <div style={{ marginTop: 24 }}>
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
              </div>
            )}

            {/* 10. ZÁLOHA & VET360 LITE */}
            {section === 'backup' && (
              <div style={{ maxWidth: 700 }}>
                <div className="vet-brevo-page-header">
                  <h1 className="vet-brevo-page-h1">Záloha & Vetivo LITE</h1>
                </div>
                <Card
                  tone="cream"
                  title="Krizová nezávislost praxe (Vetivo LITE)"
                  subtitle="Kompletní export dat v otevřených formátech bez závislosti na serveru i internetu."
                >
                  <p style={{ marginTop: 0, color: 'var(--vet-text-muted)', fontSize: 15 }}>
                    {applyCzechTypography(
                      'Stáhněte si kdykoliv kompletní data praxe v otevřeném formátu JSON nebo samostatný nouzový prohlížeč prohlizec.html, který funguje v notebooku i v terénu bez připojení.'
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

            {/* 11. VLASTNÍ POLE A ŠABLONY */}
            {section === 'custom_fields' && (
              <div style={{ maxWidth: 780 }}>
                <div className="vet-brevo-page-header">
                  <div>
                    <h1 className="vet-brevo-page-h1">Vlastní pole a atributy</h1>
                    <p style={{ margin: '6px 0 0 0', fontSize: 14, color: 'var(--vet-text-muted)' }}>
                      Rozšiřte karty pacientů, majitelů nebo návštěv o vlastní evidenční pole.
                    </p>
                  </div>
                </div>

                <Card style={{ marginBottom: 20 }}>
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
                      <Field label="Entita">
                        <Select
                          value={newAttrEntity}
                          onChange={(e) => setNewAttrEntity(e.target.value as any)}
                        >
                          <option value="patient">Pacient</option>
                          <option value="client">Majitel (klient)</option>
                          <option value="visit">Klinická návštěva</option>
                        </Select>
                      </Field>
                    </div>
                    <div style={{ flex: 1, minWidth: 130 }}>
                      <Field label="Typ">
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
                          'Vlastní atribut byl přidán.'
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
                    { key: 'type', header: 'Typ hodnoty', render: (a) => a.type },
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
                              'Atribut byl odstraněn.'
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

            {/* 12. KLIENTI A KARTOTÉKA (/contact/settings card hub archetype) */}
            {section === 'crm_clients' && (
              <div>
                {!clientsDrilldown ? (
                  <>
                    <div className="vet-brevo-page-header">
                      <h1 className="vet-brevo-page-h1">Nastavení klientů a kartotéky</h1>
                    </div>
                    <div className="vet-brevo-hub-stack">
                      <button
                        type="button"
                        className="vet-brevo-hub-card"
                        onClick={() => setSection('custom_fields')}
                      >
                        <Sliders size={24} strokeWidth={1.7} className="vet-brevo-hub-icon" />
                        <div>
                          <div className="vet-brevo-hub-title">Atributy klientů a pacientů</div>
                          <div className="vet-brevo-hub-desc">
                            Nastavte vlastní pole pro evidenci majitelů, stájí i pacientů.
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        className="vet-brevo-hub-card"
                        onClick={() => setClientsDrilldown('consents')}
                      >
                        <FileText size={24} strokeWidth={1.7} className="vet-brevo-hub-icon" />
                        <div>
                          <div className="vet-brevo-hub-title">Skupiny souhlasů (GDPR)</div>
                          <div className="vet-brevo-hub-desc">
                            Spravujte souhlasy majitelů pro léčbu, upomínky a klientský portál.
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        className="vet-brevo-hub-card"
                        onClick={() => setClientsDrilldown('reminders')}
                      >
                        <Mail size={24} strokeWidth={1.7} className="vet-brevo-hub-icon" />
                        <div>
                          <div className="vet-brevo-hub-title">Upomínky vakcinací a lhůt</div>
                          <div className="vet-brevo-hub-desc">
                            Automatické kontroly pravidelných očkování, odčervení a ochranných lhůt.
                          </div>
                        </div>
                      </button>
                    </div>
                  </>
                ) : (
                  <div style={{ maxWidth: 680 }}>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setClientsDrilldown(null)}
                      style={{ marginBottom: 14 }}
                    >
                      <ArrowLeft size={15} /> Zpět na nastavení klientů
                    </Button>

                    {clientsDrilldown === 'consents' && (
                      <Card title="Skupiny souhlasů GDPR">
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                          {settings.consentGroups.map((g) => (
                            <div
                              key={g.id}
                              style={{
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                padding: '10px 12px',
                                border: '1px solid var(--vet-border-subtle)',
                                borderRadius: 10,
                              }}
                            >
                              <div>
                                <div style={{ fontWeight: 600 }}>{g.name}</div>
                                <div style={{ fontSize: 12.5, color: 'var(--vet-text-muted)' }}>
                                  {g.required ? 'Povinný souhlas' : 'Volitelný souhlas'}
                                </div>
                              </div>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() =>
                                  handleSavePreferences(
                                    {
                                      consentGroups: settings.consentGroups.filter((x) => x.id !== g.id),
                                    },
                                    'Skupina souhlasů odstraněna.'
                                  )
                                }
                              >
                                <Trash2 size={14} />
                              </Button>
                            </div>
                          ))}
                          <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                            <Input
                              value={newConsentName}
                              onChange={(e) => setNewConsentName(e.target.value)}
                              placeholder="Název nové skupiny souhlasu…"
                            />
                            <Button
                              onClick={async () => {
                                if (!newConsentName.trim()) return;
                                const next = [
                                  ...settings.consentGroups,
                                  {
                                    id: `gdpr_${Date.now()}`,
                                    name: newConsentName.trim(),
                                    required: false,
                                  },
                                ];
                                setNewConsentName('');
                                await handleSavePreferences(
                                  { consentGroups: next },
                                  'Skupina souhlasů přidána.'
                                );
                              }}
                            >
                              Přidat
                            </Button>
                          </div>
                        </div>
                      </Card>
                    )}

                    {clientsDrilldown === 'reminders' && (
                      <Card title="Upomínky vakcinací a lhůt">
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                          <Switch
                            checked={settings.crmNotifications.vaccineReminder}
                            onChange={(val) =>
                              setSettings((prev) => ({
                                ...prev,
                                crmNotifications: { ...prev.crmNotifications, vaccineReminder: val },
                              }))
                            }
                            label="Odesílat upozornění před vypršením vakcinace"
                          />
                          <Switch
                            checked={settings.crmNotifications.labResult}
                            onChange={(val) =>
                              setSettings((prev) => ({
                                ...prev,
                                crmNotifications: { ...prev.crmNotifications, labResult: val },
                              }))
                            }
                            label="Upozornit na doručený laboratorní výsledek"
                          />
                          <div>
                            <Button
                              onClick={() =>
                                handleSavePreferences(
                                  { crmNotifications: settings.crmNotifications },
                                  'Nastavení upomínek bylo uloženo.'
                                )
                              }
                            >
                              Uložit upomínky
                            </Button>
                          </div>
                        </div>
                      </Card>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 13. NÁVŠTĚVY A KANBAN (/crm/settings 5-card hub archetype) */}
            {section === 'crm_visits' && (
              <div>
                {!visitsDrilldown ? (
                  <>
                    <div className="vet-brevo-page-header">
                      <h1 className="vet-brevo-page-h1">Nastavení</h1>
                    </div>

                    <div className="vet-brevo-hub-stack">
                      <button
                        type="button"
                        className="vet-brevo-hub-card"
                        onClick={() => setVisitsDrilldown('notifications')}
                      >
                        <Bell size={24} strokeWidth={1.7} className="vet-brevo-hub-icon" />
                        <div>
                          <div className="vet-brevo-hub-title">Moje notifikace</div>
                          <div className="vet-brevo-hub-desc">
                            Nastavte, o jakých událostech návštěv a dokladů chcete dostávat upozornění
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        className="vet-brevo-hub-card"
                        onClick={() => setSection('users')}
                      >
                        <Users size={24} strokeWidth={1.7} className="vet-brevo-hub-icon" />
                        <div>
                          <div className="vet-brevo-hub-title">Spolupráce týmu</div>
                          <div className="vet-brevo-hub-desc">
                            Pozvěte lékaře, asistenty a účetní do své veterinární praxe
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        className="vet-brevo-hub-card"
                        onClick={() => setVisitsDrilldown('stages')}
                      >
                        <Kanban size={24} strokeWidth={1.7} className="vet-brevo-hub-icon" />
                        <div>
                          <div className="vet-brevo-hub-title">Nastavení fází a Kanbanu</div>
                          <div className="vet-brevo-hub-desc">
                            Upravte své Kanban sloupce, fáze návštěv a zobrazení karet
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        className="vet-brevo-hub-card"
                        onClick={() => setSection('custom_fields')}
                      >
                        <Sliders size={24} strokeWidth={1.7} className="vet-brevo-hub-icon" />
                        <div>
                          <div className="vet-brevo-hub-title">Atributy návštěv a případů</div>
                          <div className="vet-brevo-hub-desc">
                            Spravujte nebo vytvářejte vlastní pole pro návštěvy, pacienty a klienty
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        className="vet-brevo-hub-card"
                        onClick={() => {
                          setBillingTab('bank');
                          navigateSection('billing');
                        }}
                      >
                        <Coins size={24} strokeWidth={1.7} className="vet-brevo-hub-icon" />
                        <div>
                          <div className="vet-brevo-hub-title">Fakturace, banky a DPH</div>
                          <div className="vet-brevo-hub-desc">
                            Bankovní účet, splatnost faktur, výchozí měna a časové sazby DPH
                          </div>
                        </div>
                      </button>
                    </div>
                  </>
                ) : (
                  <div style={{ maxWidth: 680 }}>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setVisitsDrilldown(null)}
                      style={{ marginBottom: 14 }}
                    >
                      <ArrowLeft size={15} /> Zpět na nastavení
                    </Button>

                    {visitsDrilldown === 'notifications' && (
                      <Card title="Moje notifikace událostí">
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                          <Switch
                            checked={settings.crmNotifications.newVisit}
                            onChange={(val) =>
                              setSettings((prev) => ({
                                ...prev,
                                crmNotifications: { ...prev.crmNotifications, newVisit: val },
                              }))
                            }
                            label="Nová naplánovaná návštěva nebo požadavek z portálu majitele"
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
                            checked={settings.crmNotifications.vaccineReminder}
                            onChange={(val) =>
                              setSettings((prev) => ({
                                ...prev,
                                crmNotifications: { ...prev.crmNotifications, vaccineReminder: val },
                              }))
                            }
                            label="Blížící se termín kontroly nebo přeočkování"
                          />
                          <div>
                            <Button
                              onClick={() =>
                                handleSavePreferences(
                                  { crmNotifications: settings.crmNotifications },
                                  'Notifikace událostí byly uloženy.'
                                )
                              }
                            >
                              Uložit notifikace
                            </Button>
                          </div>
                        </div>
                      </Card>
                    )}

                    {visitsDrilldown === 'stages' && (
                      <Card title="Nastavení fází a sloupců Kanbanu">
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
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
                                    'Fáze byla odebrána.'
                                  )
                                }
                              >
                                <Trash2 size={14} />
                              </Button>
                            </div>
                          ))}

                          <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                            <Input
                              value={newStageLabel}
                              onChange={(e) => setNewStageLabel(e.target.value)}
                              placeholder="Název nové fáze (např. Čeká na platbu)…"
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
                                  'Nová fáze Kanbanu byla přidána.'
                                );
                              }}
                            >
                              Přidat fázi
                            </Button>
                          </div>
                        </div>
                      </Card>
                    )}

                    {visitsDrilldown === 'currency' && (
                      <Card title="Měna a fakturační pravidla">
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                          <div>
                            <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 8 }}>
                              Výchozí měna
                            </div>
                            <div className="vet-brevo-radio-row">
                              {(['CZK', 'EUR'] as const).map((cur) => (
                                <label key={cur} className="vet-brevo-radio-label">
                                  <input
                                    type="radio"
                                    name="crmCurrency"
                                    checked={settings.currency === cur}
                                    onChange={() =>
                                      setSettings((prev) => ({ ...prev, currency: cur }))
                                    }
                                  />
                                  <span>{cur}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                          <Field label="Výchozí splatnost faktur (dny)">
                            <Input
                              type="number"
                              value={String(settings.invoiceDueDays)}
                              onChange={(e) =>
                                setSettings((prev) => ({
                                  ...prev,
                                  invoiceDueDays: Math.max(1, Number(e.target.value) || 14),
                                }))
                              }
                            />
                          </Field>
                          <div>
                            <Button
                              onClick={() =>
                                handleSavePreferences(
                                  {
                                    currency: settings.currency,
                                    invoiceDueDays: settings.invoiceDueDays,
                                  },
                                  'Měna a fakturační pravidla byly uloženy.'
                                )
                              }
                            >
                              Uložit pravidla
                            </Button>
                          </div>
                        </div>
                      </Card>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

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
    </div>
  );
};
