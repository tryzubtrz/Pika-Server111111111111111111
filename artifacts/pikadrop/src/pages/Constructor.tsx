import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Settings,
  CreditCard,
  Users,
  Shield,
  Crown,
  ChevronDown,
  ChevronUp,
  Check,
  X,
  Search,
  RotateCcw,
  UserPlus,
  AlertTriangle,
  Server,
  Eye,
  EyeOff,
  Mail,
  Send,
  Smartphone,
  Copy,
  CheckCircle2,
  ExternalLink,
  Bot,
  Link,
} from "lucide-react";
import {
  useListConstructorModules,
  usePatchConstructorModule,
  useListPaymentProviders,
  useUpdatePaymentProvider,
  useListConstructorUsers,
  useGetConstructorUserPermissions,
  useSetConstructorUserPermissions,
  useListConstructorAdmins,
  useGetConstructorAdminPermissions,
  useSetConstructorAdminPermissions,
  useListFounders,
  useAddFounder,
  useRemoveFounder,
  useTransferSuperFounder,
  useGetAuthModeSetting,
  useSetAuthModeSetting,
  type ConstructorModule,
  type PaymentProvider,
  type ConstructorUserSummary,
  type ConstructorAdminSummary,
  type Founder,
  getListConstructorModulesQueryKey,
  getListPaymentProvidersQueryKey,
  getListConstructorUsersQueryKey,
  getListConstructorAdminsQueryKey,
  getListFoundersQueryKey,
  getGetConstructorUserPermissionsQueryKey,
  getGetConstructorAdminPermissionsQueryKey,
  getGetAuthModeSettingQueryKey,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const GROUP_ICONS: Record<string, React.ReactNode> = {
  buyer: <Users className="w-4 h-4" />,
  buyer_privacy: <Shield className="w-4 h-4" />,
  products: <Settings className="w-4 h-4" />,
  security: <Shield className="w-4 h-4" />,
  bot: <Settings className="w-4 h-4" />,
  admin_sales: <Users className="w-4 h-4" />,
  admin_location: <Settings className="w-4 h-4" />,
  payments_config: <CreditCard className="w-4 h-4" />,
};

const PROVIDER_COLORS: Record<string, string> = {
  ton: "bg-blue-500/20 text-blue-400 border-blue-500/30",
  tron: "bg-red-500/20 text-red-400 border-red-500/30",
  telegram_stars: "bg-yellow-500/20 text-yellow-400 border-yellow-500/30",
  cryptobot: "bg-cyan-500/20 text-cyan-400 border-cyan-500/30",
  monero: "bg-orange-500/20 text-orange-400 border-orange-500/30",
  lightning: "bg-yellow-500/20 text-yellow-300 border-yellow-500/30",
  nowpayments: "bg-purple-500/20 text-purple-400 border-purple-500/30",
  coinbase: "bg-blue-600/20 text-blue-300 border-blue-600/30",
  stripe: "bg-indigo-500/20 text-indigo-400 border-indigo-500/30",
  interac: "bg-green-500/20 text-green-400 border-green-500/30",
  zelle: "bg-purple-600/20 text-purple-300 border-purple-600/30",
  manual: "bg-zinc-500/20 text-zinc-400 border-zinc-500/30",
};

const REGION_FLAGS: Record<string, string> = {
  global: "🌍",
  canada: "🇨🇦",
  usa: "🇺🇸",
};

function ModuleBadge({ module }: { module: ConstructorModule }) {
  if (module.scope === "auto") return <span className="text-[9px] font-black tracking-widest">🤖 АВТО</span>;
  if (module.key.includes("anonymous") || module.key.includes("privacy"))
    return <span className="text-[9px] font-black tracking-widest">🔐 АНОНІМНО</span>;
  return <span className="text-[9px] font-black tracking-widest">❗ РУЧНЕ</span>;
}

function GlobalModulesTab() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: modules, isLoading } = useListConstructorModules();
  const patchModule = usePatchConstructorModule();

  const grouped = modules?.reduce((acc, mod) => {
    if (!acc[mod.group]) acc[mod.group] = [];
    acc[mod.group].push(mod);
    return acc;
  }, {} as Record<string, ConstructorModule[]>) ?? {};

  const handleToggle = (key: string, enabled: boolean) => {
    patchModule.mutate(
      { key, data: { enabled } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListConstructorModulesQueryKey() });
          toast({ description: "Модуль оновлено" });
        },
        onError: () => {
          toast({ description: "Помилка оновлення", variant: "destructive" });
        },
      }
    );
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
        Завантаження…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {Object.entries(grouped).map(([group, mods]) => {
        const enabledCount = mods.filter((m) => m.enabled).length;
        return (
          <div
            key={group}
            className="rounded-2xl bg-card border border-border/50 overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-border/30 flex items-center gap-3 bg-muted/30">
              <div className="w-8 h-8 rounded-lg bg-primary/20 flex items-center justify-center text-primary">
                {GROUP_ICONS[group] || <Settings className="w-4 h-4" />}
              </div>
              <div className="flex-1">
                <p className="font-bold text-sm uppercase tracking-widest">{group}</p>
                <p className="text-[10px] text-muted-foreground font-mono">
                  {enabledCount}/{mods.length} активно
                </p>
              </div>
            </div>
            <div className="divide-y divide-border/20">
              {mods.map((mod) => (
                <div key={mod.key} className="p-3 flex items-center gap-3 group">
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-sm">{mod.label}</p>
                      <ModuleBadge module={mod} />
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-tight">
                      {mod.description}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div
                      className={`w-2 h-2 rounded-full ${
                        mod.enabled
                          ? "bg-emerald-400"
                          : mod.defaultEnabled
                          ? "bg-zinc-500"
                          : "bg-red-400"
                      }`}
                    />
                    <Switch
                      checked={mod.enabled}
                      onCheckedChange={(v) => handleToggle(mod.key, v)}
                      disabled={patchModule.isPending}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PaymentProvidersTab() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: providers, isLoading } = useListPaymentProviders();
  const updateProvider = useUpdatePaymentProvider();

  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [editForm, setEditForm] = useState<Record<number, Partial<PaymentProvider>>>({});

  const toggleExpand = (id: number) => {
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
    if (!editForm[id] && providers) {
      const p = providers.find((pr) => pr.id === id);
      if (p) {
        setEditForm((prev) => ({
          ...prev,
          [id]: {
            enabled: p.enabled,
            timeoutMinutes: p.timeoutMinutes,
            buyerInstructions: p.buyerInstructions ?? "",
          },
        }));
      }
    }
  };

  const handleSave = (provider: PaymentProvider) => {
    const form = editForm[provider.id];
    if (!form) return;

    updateProvider.mutate(
      {
        type: provider.type,
        data: {
          enabled: form.enabled,
          timeoutMinutes: form.timeoutMinutes,
          buyerInstructions: form.buyerInstructions || undefined,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListPaymentProvidersQueryKey() });
          toast({ description: `${provider.label} оновлено` });
        },
        onError: () => {
          toast({ description: "Помилка оновлення", variant: "destructive" });
        },
      }
    );
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12 text-muted-foreground text-sm">
        Завантаження…
      </div>
    );
  }

  if (!providers || providers.length === 0) {
    return (
      <div className="rounded-2xl border border-border/50 bg-card p-8 text-center space-y-2">
        <p className="text-sm font-medium text-muted-foreground">Платіжні методи не знайдено</p>
        <p className="text-xs text-muted-foreground">Перезавантажте сторінку — методи завантажуються при першому відкритті конструктора.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {providers.map((provider) => {
        const isExpanded = expanded[provider.id];
        const form = editForm[provider.id] ?? provider;
        const colorClass = PROVIDER_COLORS[provider.type] || PROVIDER_COLORS.manual;

        return (
          <div
            key={provider.id}
            className={`rounded-2xl border overflow-hidden ${colorClass}`}
          >
            <button
              type="button"
              onClick={() => toggleExpand(provider.id)}
              className="w-full p-4 flex items-center gap-3 text-left"
            >
              <div className="flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-black text-base uppercase tracking-wide">
                    {provider.label}
                  </p>
                  <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-current/20">
                    {REGION_FLAGS[provider.region] || "🌍"}
                  </span>
                  {provider.autonomous ? (
                    <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-current/20">
                      🤖 АВТОНОМНИЙ
                    </span>
                  ) : (
                    <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-current/20">
                      ❗ РУЧНЕ ПІДТВЕРДЖЕННЯ
                    </span>
                  )}
                  {provider.requiresVerification && (
                    <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-amber-500/30 text-amber-300">
                      ⚠️ KYC
                    </span>
                  )}
                </div>
                <p className="text-[11px] opacity-90">{provider.description}</p>
                <div className="flex items-center gap-2 text-[10px] font-mono">
                  {provider.forPhysical && <span>📦 Фізичні</span>}
                  {provider.forDigital && <span>💾 Цифрові</span>}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div
                  className={`w-3 h-3 rounded-full ${
                    provider.enabled ? "bg-emerald-400" : "bg-red-400"
                  }`}
                />
                {isExpanded ? (
                  <ChevronUp className="w-5 h-5" />
                ) : (
                  <ChevronDown className="w-5 h-5" />
                )}
              </div>
            </button>

            {isExpanded && (
              <div className="border-t border-current/20 p-4 space-y-3 bg-background/5">
                <div className="flex items-center justify-between p-3 rounded-lg bg-background/50">
                  <span className="font-semibold text-sm">Активний</span>
                  <Switch
                    checked={form.enabled ?? provider.enabled}
                    onCheckedChange={(v) =>
                      setEditForm((prev) => ({
                        ...prev,
                        [provider.id]: { ...prev[provider.id], enabled: v },
                      }))
                    }
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase tracking-widest opacity-70">
                    Таймаут (хвилини)
                  </label>
                  <Input
                    type="number"
                    value={form.timeoutMinutes ?? provider.timeoutMinutes}
                    onChange={(e) =>
                      setEditForm((prev) => ({
                        ...prev,
                        [provider.id]: {
                          ...prev[provider.id],
                          timeoutMinutes: Number(e.target.value),
                        },
                      }))
                    }
                    className="bg-background/50"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase tracking-widest opacity-70">
                    Інструкції для покупця
                  </label>
                  <Textarea
                    value={form.buyerInstructions ?? provider.buyerInstructions ?? ""}
                    onChange={(e) =>
                      setEditForm((prev) => ({
                        ...prev,
                        [provider.id]: {
                          ...prev[provider.id],
                          buyerInstructions: e.target.value,
                        },
                      }))
                    }
                    rows={3}
                    className="bg-background/50"
                  />
                </div>

                {provider.adminSetupHint && (
                  <div className="p-3 rounded-lg bg-background/50 border border-border/30">
                    <p className="text-[10px] font-bold uppercase tracking-widest opacity-70 mb-2">
                      Як підключити:
                    </p>
                    <pre className="text-[10px] font-mono whitespace-pre-wrap opacity-80 leading-relaxed">
                      {provider.adminSetupHint}
                    </pre>
                  </div>
                )}

                <Button
                  onClick={() => handleSave(provider)}
                  disabled={updateProvider.isPending}
                  className="w-full"
                  size="sm"
                >
                  Зберегти
                </Button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function BuyerPermissionsPanel({ telegramId }: { telegramId: number }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: perms, isLoading } = useGetConstructorUserPermissions(telegramId);
  const setPerms = useSetConstructorUserPermissions();

  const [overrides, setOverrides] = useState<Record<string, boolean | null>>({});

  const handleOverride = (key: string, value: boolean | null) => {
    setOverrides((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = () => {
    setPerms.mutate(
      { id: telegramId, data: overrides },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({
            queryKey: getGetConstructorUserPermissionsQueryKey(telegramId),
          });
          queryClient.invalidateQueries({ queryKey: getListConstructorUsersQueryKey() });
          toast({ description: "Дозволи оновлено" });
        },
        onError: () => {
          toast({ description: "Помилка оновлення", variant: "destructive" });
        },
      }
    );
  };

  const handleReset = () => {
    const reset: Record<string, boolean | null> = {};
    perms?.modules.forEach((m) => {
      reset[m.key] = null;
    });
    setOverrides(reset);
  };

  if (isLoading) {
    return <div className="text-sm text-muted-foreground py-4">Завантаження…</div>;
  }

  if (!perms) return null;

  const grouped = perms.modules.reduce((acc, mod) => {
    if (!acc[mod.group]) acc[mod.group] = [];
    acc[mod.group].push(mod);
    return acc;
  }, {} as Record<string, typeof perms.modules>);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 p-3 rounded-xl bg-card border border-border/50">
        <Users className="w-5 h-5 text-primary shrink-0" />
        <div className="flex-1">
          <p className="font-bold text-sm">
            {perms.user.firstName || perms.user.username || `ID ${perms.user.telegramId}`}
          </p>
          {perms.user.username && (
            <p className="text-xs text-muted-foreground">@{perms.user.username}</p>
          )}
        </div>
        <Button onClick={handleReset} variant="outline" size="sm">
          <RotateCcw className="w-3 h-3 mr-1" />
          Скинути всі
        </Button>
      </div>

      {Object.entries(grouped).map(([group, mods]) => (
        <div key={group} className="rounded-xl bg-card border border-border/50 overflow-hidden">
          <div className="px-3 py-2 bg-muted/30 border-b border-border/30 font-bold text-xs uppercase tracking-widest">
            {group}
          </div>
          <div className="divide-y divide-border/20">
            {mods.map((mod) => {
              const currentOverride =
                overrides[mod.key] !== undefined ? overrides[mod.key] : mod.override;
              const effectiveState =
                currentOverride !== null ? currentOverride : mod.globalEnabled;

              return (
                <div key={mod.key} className="p-3 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm">{mod.label}</p>
                    <p className="text-[10px] text-muted-foreground">{mod.description}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div
                      className={`w-2 h-2 rounded-full ${
                        currentOverride === null
                          ? "bg-zinc-500"
                          : effectiveState
                          ? "bg-emerald-400"
                          : "bg-red-400"
                      }`}
                    />
                    <select
                      value={
                        currentOverride === null
                          ? "inherit"
                          : currentOverride
                          ? "on"
                          : "off"
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        handleOverride(
                          mod.key,
                          val === "inherit" ? null : val === "on"
                        );
                      }}
                      className="text-xs bg-background border border-border rounded px-2 py-1"
                    >
                      <option value="inherit">
                        Глобально ({mod.globalEnabled ? "✓" : "✗"})
                      </option>
                      <option value="on">Примусово ВКЛ</option>
                      <option value="off">Примусово ВИКЛ</option>
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <Button onClick={handleSave} disabled={setPerms.isPending} className="w-full">
        Зберегти зміни
      </Button>
    </div>
  );
}

function BuyersTab() {
  const { data: buyers, isLoading } = useListConstructorUsers();
  const [search, setSearch] = useState("");
  const [selectedBuyer, setSelectedBuyer] = useState<number | null>(null);

  const filtered = buyers?.filter((b) => {
    const q = search.toLowerCase();
    return (
      b.username?.toLowerCase().includes(q) ||
      b.firstName?.toLowerCase().includes(q) ||
      String(b.telegramId).includes(q)
    );
  });

  if (selectedBuyer) {
    return (
      <div className="space-y-3">
        <Button onClick={() => setSelectedBuyer(null)} variant="outline" size="sm">
          ← Назад до списку
        </Button>
        <BuyerPermissionsPanel telegramId={selectedBuyer} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Пошук за ім'ям, username або ID…"
          className="pl-10"
        />
      </div>

      {isLoading ? (
        <div className="text-sm text-muted-foreground py-8 text-center">Завантаження…</div>
      ) : (
        <div className="space-y-2">
          {filtered?.map((buyer) => (
            <button
              key={buyer.telegramId}
              onClick={() => setSelectedBuyer(buyer.telegramId)}
              className="w-full p-3 rounded-xl bg-card border border-border/50 hover:border-primary/50 transition-colors text-left flex items-center gap-3"
            >
              <div className="flex-1 min-w-0">
                <p className="font-bold text-sm truncate">
                  {buyer.firstName || buyer.username || `User ${buyer.telegramId}`}
                </p>
                {buyer.username && (
                  <p className="text-xs text-muted-foreground">@{buyer.username}</p>
                )}
                <div className="flex items-center gap-2 mt-1">
                  <span className="text-[10px] font-mono text-muted-foreground">
                    ID {buyer.telegramId}
                  </span>
                  {buyer.isBanned && (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-red-500/20 text-red-400">
                      БАН
                    </span>
                  )}
                  {(buyer.purchaseCount ?? 0) > 0 && (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400">
                      {buyer.purchaseCount} купівель
                    </span>
                  )}
                  {buyer.overrideCount > 0 && (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400">
                      {buyer.overrideCount} перевизначень
                    </span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function AdminPermissionsPanel({ adminId }: { adminId: number }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: perms, isLoading } = useGetConstructorAdminPermissions(adminId);
  const setPerms = useSetConstructorAdminPermissions();

  const [overrides, setOverrides] = useState<Record<string, boolean | null>>({});

  const handleOverride = (key: string, value: boolean | null) => {
    setOverrides((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = () => {
    setPerms.mutate(
      { id: adminId, data: overrides },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({
            queryKey: getGetConstructorAdminPermissionsQueryKey(adminId),
          });
          queryClient.invalidateQueries({ queryKey: getListConstructorAdminsQueryKey() });
          toast({ description: "Дозволи адміна оновлено" });
        },
        onError: () => {
          toast({ description: "Помилка оновлення", variant: "destructive" });
        },
      }
    );
  };

  const handleReset = () => {
    const reset: Record<string, boolean | null> = {};
    perms?.modules.forEach((m) => {
      reset[m.key] = null;
    });
    setOverrides(reset);
  };

  if (isLoading) {
    return <div className="text-sm text-muted-foreground py-4">Завантаження…</div>;
  }

  if (!perms) return null;

  const grouped = perms.modules.reduce((acc, mod) => {
    if (!acc[mod.group]) acc[mod.group] = [];
    acc[mod.group].push(mod);
    return acc;
  }, {} as Record<string, typeof perms.modules>);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 p-3 rounded-xl bg-card border border-border/50">
        <Shield className="w-5 h-5 text-primary shrink-0" />
        <div className="flex-1">
          <p className="font-bold text-sm">
            {perms.admin.username || `Admin #${perms.admin.id}`}
          </p>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-primary/20 text-primary uppercase">
              {perms.admin.role}
            </span>
            {!perms.admin.isActive && (
              <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-red-500/20 text-red-400">
                ДЕАКТИВОВАНО
              </span>
            )}
          </div>
        </div>
        <Button onClick={handleReset} variant="outline" size="sm">
          <RotateCcw className="w-3 h-3 mr-1" />
          Скинути
        </Button>
      </div>

      {Object.entries(grouped).map(([group, mods]) => (
        <div key={group} className="rounded-xl bg-card border border-border/50 overflow-hidden">
          <div className="px-3 py-2 bg-muted/30 border-b border-border/30 font-bold text-xs uppercase tracking-widest">
            {group}
          </div>
          <div className="divide-y divide-border/20">
            {mods.map((mod) => {
              const currentOverride =
                overrides[mod.key] !== undefined ? overrides[mod.key] : mod.override;

              return (
                <div key={mod.key} className="p-3 flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm">{mod.label}</p>
                    <p className="text-[10px] text-muted-foreground">{mod.description}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div
                      className={`w-2 h-2 rounded-full ${
                        currentOverride === null
                          ? "bg-zinc-500"
                          : currentOverride
                          ? "bg-emerald-400"
                          : "bg-red-400"
                      }`}
                    />
                    <select
                      value={
                        currentOverride === null
                          ? "inherit"
                          : currentOverride
                          ? "on"
                          : "off"
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        handleOverride(
                          mod.key,
                          val === "inherit" ? null : val === "on"
                        );
                      }}
                      className="text-xs bg-background border border-border rounded px-2 py-1"
                    >
                      <option value="inherit">За замовчуванням</option>
                      <option value="on">Примусово ВКЛ</option>
                      <option value="off">Примусово ВИКЛ</option>
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <Button onClick={handleSave} disabled={setPerms.isPending} className="w-full">
        Зберегти зміни
      </Button>
    </div>
  );
}

function AdminsTab() {
  const { data: admins, isLoading } = useListConstructorAdmins();
  const [selectedAdmin, setSelectedAdmin] = useState<number | null>(null);

  if (selectedAdmin) {
    return (
      <div className="space-y-3">
        <Button onClick={() => setSelectedAdmin(null)} variant="outline" size="sm">
          ← Назад до списку
        </Button>
        <AdminPermissionsPanel adminId={selectedAdmin} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {isLoading ? (
        <div className="text-sm text-muted-foreground py-8 text-center">Завантаження…</div>
      ) : (
        <div className="space-y-2">
          {admins?.map((admin) => (
            <button
              key={admin.id}
              onClick={() => setSelectedAdmin(admin.id)}
              className="w-full p-3 rounded-xl bg-card border border-border/50 hover:border-primary/50 transition-colors text-left flex items-center gap-3"
            >
              <div className="flex-1 min-w-0">
                <p className="font-bold text-sm truncate">
                  {admin.username || `Admin #${admin.id}`}
                </p>
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-primary/20 text-primary uppercase">
                    {admin.role}
                  </span>
                  {admin.isMain && (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400">
                      👑 ГОЛОВНИЙ
                    </span>
                  )}
                  {!admin.isActive && (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-red-500/20 text-red-400">
                      ДЕАКТИВОВАНО
                    </span>
                  )}
                  {admin.overrideCount > 0 && (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-400">
                      {admin.overrideCount} перевизначень
                    </span>
                  )}
                  {admin.telegramId && (
                    <span className="text-[10px] font-mono text-muted-foreground">
                      TG: {admin.telegramId}
                    </span>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function FoundersTab() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data, isLoading } = useListFounders();
  const addFounder = useAddFounder();
  const removeFounder = useRemoveFounder();
  const transfer = useTransferSuperFounder();

  const [addOpen, setAddOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [newTgId, setNewTgId] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newTier, setNewTier] = useState("founder");
  const [transferTarget, setTransferTarget] = useState("");

  const handleAdd = () => {
    if (!newTgId && !newEmail) {
      toast({ description: "Вкажіть Telegram ID або email", variant: "destructive" });
      return;
    }
    addFounder.mutate(
      {
        data: {
          telegramId: newTgId ? Number(newTgId) : undefined,
          email: newEmail || undefined,
          displayName: newDisplayName || undefined,
          tier: newTier,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListFoundersQueryKey() });
          setAddOpen(false);
          setNewTgId("");
          setNewEmail("");
          setNewDisplayName("");
          setNewTier("founder");
          toast({ description: "Засновника додано" });
        },
        onError: () => {
          toast({ description: "Помилка додавання", variant: "destructive" });
        },
      }
    );
  };

  const handleRemove = (id: number) => {
    if (!confirm("Видалити засновника?")) return;
    removeFounder.mutate(
      { id },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListFoundersQueryKey() });
          toast({ description: "Засновника видалено" });
        },
        onError: () => {
          toast({ description: "Помилка видалення", variant: "destructive" });
        },
      }
    );
  };

  const handleTransfer = () => {
    if (!transferTarget) {
      toast({ description: "Вкажіть ID засновника", variant: "destructive" });
      return;
    }
    transfer.mutate(
      { data: { targetFounderId: Number(transferTarget), confirmPhrase: "TRANSFER" } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListFoundersQueryKey() });
          setTransferOpen(false);
          setTransferTarget("");
          toast({ description: "Права super_founder передано" });
        },
        onError: () => {
          toast({ description: "Помилка передачі прав", variant: "destructive" });
        },
      }
    );
  };

  const tierIcons: Record<string, string> = {
    super_founder: "👑👑👑",
    founder: "👑👑",
    owner: "👑",
  };

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <Button onClick={() => setAddOpen(true)} className="flex-1">
          <UserPlus className="w-4 h-4 mr-1" />
          Додати засновника
        </Button>
        <Button onClick={() => setTransferOpen(true)} variant="outline">
          <Crown className="w-4 h-4 mr-1" />
          Передати права
        </Button>
      </div>

      {isLoading ? (
        <div className="text-sm text-muted-foreground py-8 text-center">Завантаження…</div>
      ) : (
        <div className="space-y-2">
          {data?.founders.map((founder) => (
            <div
              key={founder.id}
              className="p-4 rounded-xl bg-card border border-border/50 flex items-center gap-3"
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-bold text-sm">
                    {founder.displayName || founder.email || `ID ${founder.telegramId}`}
                  </p>
                  <span className="text-base">{tierIcons[founder.tier] || "👤"}</span>
                  <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-primary/20 text-primary uppercase">
                    {founder.tier}
                  </span>
                  {!founder.isActive && (
                    <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-red-500/20 text-red-400">
                      ДЕАКТИВОВАНО
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 mt-1 text-[10px] text-muted-foreground font-mono">
                  {founder.telegramId && <span>TG: {founder.telegramId}</span>}
                  {founder.email && <span>{founder.email}</span>}
                </div>
              </div>
              {founder.tier !== "super_founder" && (
                <Button
                  onClick={() => handleRemove(founder.id)}
                  variant="ghost"
                  size="sm"
                  className="text-destructive"
                >
                  <X className="w-4 h-4" />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Додати засновника</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-bold">Telegram ID</label>
              <Input
                type="number"
                value={newTgId}
                onChange={(e) => setNewTgId(e.target.value)}
                placeholder="12345678"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold">Email (альтернативно)</label>
              <Input
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="founder@example.com"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold">Ім'я (опціонально)</label>
              <Input
                value={newDisplayName}
                onChange={(e) => setNewDisplayName(e.target.value)}
                placeholder="John Doe"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold">Рівень</label>
              <Select value={newTier} onValueChange={setNewTier}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="owner">👑 Owner</SelectItem>
                  <SelectItem value="founder">👑👑 Founder</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAddOpen(false)}>
              Скасувати
            </Button>
            <Button onClick={handleAdd} disabled={addFounder.isPending}>
              Додати
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Передати права Super Founder</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-start gap-2">
              <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
              <p className="text-xs text-amber-300 leading-relaxed">
                <strong>УВАГА:</strong> Ви передасте ВСІ права super_founder іншому засновнику.
                Ви втратите можливість керувати іншими засновниками.
              </p>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold">ID засновника (з списку вище)</label>
              <Input
                type="number"
                value={transferTarget}
                onChange={(e) => setTransferTarget(e.target.value)}
                placeholder="Founder ID"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTransferOpen(false)}>
              Скасувати
            </Button>
            <Button
              onClick={handleTransfer}
              disabled={transfer.isPending}
              variant="destructive"
            >
              Підтвердити передачу
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mini App Setup Guide
// ---------------------------------------------------------------------------
function CopyRow({ label, value }: { label: string; value: string }) {
  const { toast } = useToast();
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(value).then(() => {
      setCopied(true);
      toast({ description: `Скопійовано: ${label}` });
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div className="space-y-1">
      <p className="text-[10px] font-bold uppercase tracking-widest opacity-60">{label}</p>
      <div className="flex items-center gap-2 bg-muted/40 rounded-xl px-3 py-2 border border-border/40">
        <code className="flex-1 text-xs font-mono text-primary break-all">{value}</code>
        <button
          onClick={handleCopy}
          className="shrink-0 text-muted-foreground hover:text-primary transition-colors"
        >
          {copied ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );
}

function MiniAppSetupGuide({ botUsername }: { botUsername?: string }) {
  const siteUrl = typeof window !== "undefined"
    ? window.location.origin
    : "https://your-site.com";
  const webhookUrl = `${siteUrl}/api/telegram/webhook`;
  const botLink = botUsername ? `https://t.me/${botUsername}` : "https://t.me/YOUR_BOT";

  const steps = [
    {
      num: "1",
      title: "Створи бота в BotFather",
      desc: "Відкрий @BotFather в Telegram і надішли /newbot. Обери назву і username (закінчується на _bot).",
      extra: (
        <a
          href="https://t.me/BotFather"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline mt-1"
        >
          <ExternalLink className="w-3 h-3" />
          Відкрити @BotFather
        </a>
      ),
    },
    {
      num: "2",
      title: "Встав токен у налаштування",
      desc: "Скопіюй токен, який дає BotFather (виглядає як 123456:ABCdef...), і встав вище в розділ «Конфігурація бота».",
    },
    {
      num: "3",
      title: "Підключи Mini App (Menu Button)",
      desc: "В BotFather надішли /setmenubutton → обери свого бота → введи URL сайту:",
      extra: <CopyRow label="Menu Button URL" value={siteUrl} />,
    },
    {
      num: "4",
      title: "Дозволь домен для Mini App",
      desc: "В BotFather надішли /setdomain → обери бота → введи домен (без https://):",
      extra: <CopyRow label="Домен" value={siteUrl.replace(/^https?:\/\//, "")} />,
    },
    {
      num: "5",
      title: "Webhook для сповіщень (опційно)",
      desc: "Якщо хочеш отримувати повідомлення від бота у застосунку — встав цей URL у BotFather через /setwebhook або в налаштуваннях Bot API:",
      extra: <CopyRow label="Webhook URL" value={webhookUrl} />,
    },
    {
      num: "6",
      title: "Готово! Перевір посилання на бота",
      desc: "Відкрий бота в Telegram — внизу має з'явитися кнопка «Відкрити сайт».",
      extra: botUsername ? (
        <a
          href={botLink}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline mt-1"
        >
          <ExternalLink className="w-3 h-3" />
          Відкрити {botLink}
        </a>
      ) : (
        <p className="text-[10px] text-muted-foreground mt-1">
          Спочатку збережи username бота у розділі «Конфігурація бота» вище ↑
        </p>
      ),
    },
  ];

  return (
    <div className="rounded-2xl bg-card border border-border/50 overflow-hidden">
      <div className="px-4 py-3 border-b border-border/30 flex items-center gap-3 bg-muted/30">
        <Bot className="w-5 h-5 text-primary" />
        <div className="flex-1">
          <p className="font-bold text-sm uppercase tracking-widest">Підключення Mini App</p>
        </div>
        <div className="flex items-center gap-1.5 bg-emerald-500/10 border border-emerald-500/30 rounded-full px-2 py-0.5">
          <Link className="w-3 h-3 text-emerald-400" />
          <span className="text-[10px] font-bold text-emerald-400 uppercase tracking-widest">Гайд</span>
        </div>
      </div>
      <div className="p-4 space-y-1">
        <p className="text-xs text-muted-foreground mb-3">
          URL цього сайту автоматично визначено:
        </p>
        <CopyRow label="Адреса сайту" value={siteUrl} />
        <div className="pt-3 space-y-4">
          {steps.map((step) => (
            <div key={step.num} className="flex gap-3">
              <div className="w-6 h-6 rounded-full bg-primary/20 flex items-center justify-center shrink-0 mt-0.5">
                <span className="text-[10px] font-black text-primary">{step.num}</span>
              </div>
              <div className="flex-1 space-y-1.5">
                <p className="text-sm font-semibold">{step.title}</p>
                <p className="text-xs text-muted-foreground leading-relaxed">{step.desc}</p>
                {step.extra}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function PlatformTab() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: authMode } = useGetAuthModeSetting();
  const setAuthMode = useSetAuthModeSetting();

  const [botToken, setBotToken] = useState("");
  const [botUsername, setBotUsername] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [ownerId, setOwnerId] = useState("");
  const [appName, setAppName] = useState("");
  const [appTagline, setAppTagline] = useState("");
  const [themeColor, setThemeColor] = useState("#FFC800");
  const [maxOpenInvoices, setMaxOpenInvoices] = useState(5);

  const [platformSettings, setPlatformSettings] = useState<{
    botConfigured: boolean;
    botUsername?: string;
    ownerId?: number;
    appName?: string;
    appTagline?: string;
    themeColor?: string;
    emailConfigured?: boolean;
    max_open_invoices?: number;
  } | null>(null);

  const [loading, setLoading] = useState(false);

  // Fetch platform settings on mount
  useState(() => {
    const fetchPlatformSettings = async () => {
      try {
        const res = await fetch("/api/admin/platform-settings", { credentials: "include" });
        if (res.ok) {
          const data = await res.json();
          setPlatformSettings(data);
          if (data.botUsername) setBotUsername(data.botUsername);
          if (data.ownerId) setOwnerId(String(data.ownerId));
          if (data.appName) setAppName(data.appName);
          if (data.appTagline) setAppTagline(data.appTagline);
          if (data.themeColor) setThemeColor(data.themeColor);
          if (data.max_open_invoices) setMaxOpenInvoices(data.max_open_invoices);
        }
      } catch {
        // Silently fail
      }
    };
    void fetchPlatformSettings();
  });

  const handleSaveBot = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/platform-settings/bot", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          token: botToken || undefined,
          username: botUsername || undefined,
        }),
      });

      if (!res.ok) throw new Error("Failed");

      toast({ description: "Налаштування бота збережено" });
    } catch {
      toast({ description: "Помилка збереження", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleSaveOwner = async () => {
    const id = parseInt(ownerId.trim(), 10);
    if (isNaN(id) || id <= 0) {
      toast({ description: "Невірний Telegram ID", variant: "destructive" });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/admin/platform-settings/owner", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ ownerId: id }),
      });

      if (!res.ok) throw new Error("Failed");

      toast({ description: "ID власника збережено" });
    } catch {
      toast({ description: "Помилка збереження", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleSaveApp = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/platform-settings/app", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name: appName || undefined,
          tagline: appTagline || undefined,
          themeColor: themeColor || undefined,
        }),
      });

      if (!res.ok) throw new Error("Failed");

      toast({ description: "Налаштування застосунку збережено" });
    } catch {
      toast({ description: "Помилка збереження", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const handleAuthModeChange = (mode: "telegram_only" | "email_only" | "both") => {
    setAuthMode.mutate(
      { data: { authMode: mode } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetAuthModeSettingQueryKey() });
          toast({ description: "Режим авторизації оновлено" });
        },
        onError: () => {
          toast({ description: "Помилка оновлення", variant: "destructive" });
        },
      }
    );
  };

  const handleSaveMaxInvoices = async () => {
    if (maxOpenInvoices < 1 || maxOpenInvoices > 50) {
      toast({ description: "Значення має бути від 1 до 50", variant: "destructive" });
      return;
    }

    setLoading(true);
    try {
      const res = await fetch("/api/admin/platform-settings/max-invoices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ maxInvoices: maxOpenInvoices }),
      });

      if (!res.ok) throw new Error("Failed");

      toast({ description: "Ліміт рахунків оновлено" });
    } catch {
      toast({ description: "Помилка збереження", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Email Warning */}
      {platformSettings?.emailConfigured === false && (
        <div className="rounded-2xl bg-amber-500/10 border border-amber-500/30 p-4 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
            <div className="flex-1 space-y-1">
              <p className="font-bold text-sm text-amber-300">
                Email не налаштовано — листи не відправляються
              </p>
              <p className="text-xs text-amber-200/70 leading-relaxed">
                Налаштуйте один з варіантів нижче в розділі <strong>Secrets</strong> (замок у бічній панелі Replit)
              </p>
            </div>
          </div>
          {/* Option A: SMTP */}
          <div className="rounded-xl bg-black/30 border border-amber-500/20 p-3 space-y-2">
            <p className="text-xs font-bold text-amber-300 uppercase tracking-widest">Варіант A — SMTP (Gmail та ін.)</p>
            <p className="text-xs text-muted-foreground">Для Gmail: увімкніть двоетапну верифікацію → <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener" className="text-primary underline">App passwords</a> → створіть пароль для «Mail»</p>
            <div className="grid grid-cols-1 gap-1 font-mono text-[11px] text-amber-200/90">
              <div className="flex gap-2"><span className="text-muted-foreground w-28 shrink-0">SMTP_HOST</span><span>smtp.gmail.com</span></div>
              <div className="flex gap-2"><span className="text-muted-foreground w-28 shrink-0">SMTP_PORT</span><span>587</span></div>
              <div className="flex gap-2"><span className="text-muted-foreground w-28 shrink-0">SMTP_USER</span><span>ваш@gmail.com</span></div>
              <div className="flex gap-2"><span className="text-muted-foreground w-28 shrink-0">SMTP_PASS</span><span>пароль-застосунку</span></div>
              <div className="flex gap-2"><span className="text-muted-foreground w-28 shrink-0">EMAIL_FROM</span><span>ваш@gmail.com</span></div>
            </div>
          </div>
          {/* Option B: Resend */}
          <div className="rounded-xl bg-black/30 border border-amber-500/20 p-3 space-y-2">
            <p className="text-xs font-bold text-amber-300 uppercase tracking-widest">Варіант B — Resend (безкоштовно)</p>
            <p className="text-xs text-muted-foreground">Зареєструйтеся на <a href="https://resend.com" target="_blank" rel="noopener" className="text-primary underline">resend.com</a> → API Keys → Create API Key</p>
            <div className="font-mono text-[11px] text-amber-200/90 flex gap-2">
              <span className="text-muted-foreground w-28 shrink-0">RESEND_API_KEY</span><span>re_xxxxxxxx</span>
            </div>
          </div>
        </div>
      )}

      {/* Bot Configuration */}
      <div className="rounded-2xl bg-card border border-border/50 overflow-hidden">
        <div className="px-4 py-3 border-b border-border/30 flex items-center gap-3 bg-muted/30">
          <Send className="w-5 h-5 text-primary" />
          <div className="flex-1">
            <p className="font-bold text-sm uppercase tracking-widest">Конфігурація бота</p>
          </div>
          <div
            className={`w-2 h-2 rounded-full ${
              platformSettings?.botConfigured ? "bg-emerald-400" : "bg-zinc-500"
            }`}
          />
        </div>
        <div className="p-4 space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-bold uppercase tracking-widest opacity-70">
              Bot Token
            </label>
            <div className="relative">
              <Input
                type={showToken ? "text" : "password"}
                value={botToken}
                onChange={(e) => setBotToken(e.target.value)}
                placeholder="••••••:XXXXXXXXXX"
                className="pr-10 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => setShowToken(!showToken)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[10px] text-muted-foreground">Зберігається зашифровано</p>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold uppercase tracking-widest opacity-70">
              Bot Username
            </label>
            <div className="flex gap-2">
              <span className="flex items-center text-muted-foreground px-3 border border-r-0 border-border rounded-l-lg bg-muted/30">
                @
              </span>
              <Input
                value={botUsername}
                onChange={(e) => setBotUsername(e.target.value)}
                placeholder="mypikabot"
                className="flex-1 rounded-l-none"
              />
            </div>
          </div>

          {/* /setdomain notice */}
          <div className="rounded-xl bg-blue-500/10 border border-blue-500/30 p-3 space-y-2">
            <div className="flex items-start gap-2">
              <Bot className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <p className="text-xs font-bold text-blue-300 uppercase tracking-widest">
                  Обов'язково: авторизуй домен у BotFather
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Telegram Login Widget (вхід через браузер) працює лише якщо домен магазину
                  дозволений у BotFather. Без цього кроку кнопка «Увійти через Telegram»
                  просто не з'явиться.
                </p>
                <div className="rounded-lg bg-black/40 border border-blue-500/20 p-2 space-y-1 font-mono text-[11px] text-blue-200/90">
                  <div>1. Відкрий <a href="https://t.me/BotFather" target="_blank" rel="noopener noreferrer" className="text-primary underline">@BotFather</a> → надішли <span className="text-blue-300 font-bold">/setdomain</span></div>
                  <div>2. Обери свого бота: <span className="text-blue-300 font-bold">@{botUsername || "yourbot"}</span></div>
                  <div>3. Введи URL магазину: <span className="text-blue-300 font-bold">{typeof window !== "undefined" ? window.location.origin : "https://your-site.com"}</span></div>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  ⚠️ Це стосується лише веб-виджета. Mini App (Telegram-вхід всередині Telegram) працює без цього кроку.
                </p>
              </div>
            </div>
          </div>

          <Button onClick={handleSaveBot} disabled={loading} className="w-full" size="sm">
            Зберегти
          </Button>
        </div>
      </div>

      {/* Owner */}
      <div className="rounded-2xl bg-card border border-border/50 overflow-hidden">
        <div className="px-4 py-3 border-b border-border/30 flex items-center gap-3 bg-muted/30">
          <Shield className="w-5 h-5 text-primary" />
          <p className="font-bold text-sm uppercase tracking-widest">Telegram ID власника</p>
        </div>
        <div className="p-4 space-y-3">
          <Input
            type="number"
            value={ownerId}
            onChange={(e) => setOwnerId(e.target.value)}
            placeholder="123456789"
            className="font-mono"
          />
          <p className="text-xs text-muted-foreground leading-relaxed">
            Цей акаунт отримуватиме системні сповіщення та одноразові паролі
          </p>
          <Button onClick={handleSaveOwner} disabled={loading} className="w-full" size="sm">
            Зберегти
          </Button>
        </div>
      </div>

      {/* Auth Mode */}
      <div className="rounded-2xl bg-card border border-border/50 overflow-hidden">
        <div className="px-4 py-3 border-b border-border/30 flex items-center gap-3 bg-muted/30">
          <Users className="w-5 h-5 text-primary" />
          <p className="font-bold text-sm uppercase tracking-widest">Спосіб входу користувачів</p>
        </div>
        <div className="p-4 space-y-2">
          <button
            onClick={() => handleAuthModeChange("telegram_only")}
            className={`w-full p-3 rounded-xl border transition-all text-left ${
              authMode?.authMode === "telegram_only"
                ? "border-primary bg-primary/10"
                : "border-border/50 bg-background/50 hover:border-primary/30"
            }`}
          >
            <div className="flex items-center gap-3">
              <Send className="w-5 h-5 text-primary" />
              <div className="flex-1">
                <p className="font-semibold text-sm">Тільки Telegram</p>
                <p className="text-xs text-muted-foreground">Mini App авторизація</p>
              </div>
            </div>
          </button>

          <button
            onClick={() => handleAuthModeChange("email_only")}
            className={`w-full p-3 rounded-xl border transition-all text-left ${
              authMode?.authMode === "email_only"
                ? "border-primary bg-primary/10"
                : "border-border/50 bg-background/50 hover:border-primary/30"
            }`}
          >
            <div className="flex items-center gap-3">
              <Mail className="w-5 h-5 text-primary" />
              <div className="flex-1">
                <p className="font-semibold text-sm">Тільки Email</p>
                <p className="text-xs text-muted-foreground">Веб-логін без Telegram</p>
              </div>
            </div>
          </button>

          <button
            onClick={() => handleAuthModeChange("both")}
            className={`w-full p-3 rounded-xl border transition-all text-left ${
              authMode?.authMode === "both"
                ? "border-primary bg-primary/10"
                : "border-border/50 bg-background/50 hover:border-primary/30"
            }`}
          >
            <div className="flex items-center gap-3">
              <div className="flex gap-1">
                <Send className="w-4 h-4 text-primary" />
                <Mail className="w-4 h-4 text-primary" />
              </div>
              <div className="flex-1">
                <p className="font-semibold text-sm">Telegram + Email</p>
                <p className="text-xs text-muted-foreground">Обидва способи</p>
              </div>
            </div>
          </button>
        </div>
      </div>

      {/* Max Open Invoices */}
      <div className="rounded-2xl bg-card border border-border/50 overflow-hidden">
        <div className="px-4 py-3 border-b border-border/30 flex items-center gap-3 bg-muted/30">
          <CreditCard className="w-5 h-5 text-primary" />
          <p className="font-bold text-sm uppercase tracking-widest">Ліміт відкритих платежів</p>
        </div>
        <div className="p-4 space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-bold uppercase tracking-widest opacity-70">
              Макс. відкритих рахунків на покупця
            </label>
            <Input
              type="number"
              min={1}
              max={50}
              value={maxOpenInvoices}
              onChange={(e) => setMaxOpenInvoices(Number(e.target.value))}
            />
          </div>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Покупець не зможе створити більше рахунків одночасно
          </p>
          <Button onClick={handleSaveMaxInvoices} disabled={loading} className="w-full" size="sm">
            Зберегти
          </Button>
        </div>
      </div>

      {/* PWA Settings */}
      <div className="rounded-2xl bg-card border border-border/50 overflow-hidden">
        <div className="px-4 py-3 border-b border-border/30 flex items-center gap-3 bg-muted/30">
          <Smartphone className="w-5 h-5 text-primary" />
          <p className="font-bold text-sm uppercase tracking-widest">Налаштування застосунку</p>
        </div>
        <div className="p-4 space-y-3">
          <div className="space-y-1">
            <label className="text-xs font-bold uppercase tracking-widest opacity-70">
              App Name
            </label>
            <Input
              value={appName}
              onChange={(e) => setAppName(e.target.value)}
              placeholder="PikaDrop"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold uppercase tracking-widest opacity-70">
              App Tagline
            </label>
            <Input
              value={appTagline}
              onChange={(e) => setAppTagline(e.target.value)}
              placeholder="Швидкий маркетплейс"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-bold uppercase tracking-widest opacity-70">
              Theme Color
            </label>
            <div className="flex gap-2">
              <Input
                type="color"
                value={themeColor}
                onChange={(e) => setThemeColor(e.target.value)}
                className="w-16 h-10 p-1 cursor-pointer"
              />
              <Input
                value={themeColor}
                onChange={(e) => setThemeColor(e.target.value)}
                placeholder="#FFC800"
                className="flex-1 font-mono"
              />
            </div>
          </div>

          <p className="text-[10px] text-muted-foreground leading-relaxed">
            Ці налаштування впливають на встановлений PWA на телефоні
          </p>

          <Button onClick={handleSaveApp} disabled={loading} className="w-full" size="sm">
            Зберегти
          </Button>
        </div>
      </div>

      {/* Mini App Setup Guide */}
      <MiniAppSetupGuide botUsername={platformSettings?.botUsername} />
    </div>
  );
}

export default function Constructor() {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary/20 flex items-center justify-center">
          <Settings className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h2 className="text-2xl font-display font-black tracking-tight text-primary">
            Конструктор сайту
          </h2>
          <p className="text-xs text-muted-foreground">
            Керування модулями, платіжними методами та правами доступу
          </p>
        </div>
      </div>

      <Tabs defaultValue="global" className="w-full">
        <ScrollArea className="w-full">
          <TabsList className="inline-flex min-w-max w-full">
            <TabsTrigger value="global" className="flex-1">
              <Settings className="w-4 h-4 mr-1" />
              Глобальні модулі
            </TabsTrigger>
            <TabsTrigger value="payments" className="flex-1">
              <CreditCard className="w-4 h-4 mr-1" />
              Платіжні методи
            </TabsTrigger>
            <TabsTrigger value="buyers" className="flex-1">
              <Users className="w-4 h-4 mr-1" />
              Покупці
            </TabsTrigger>
            <TabsTrigger value="admins" className="flex-1">
              <Shield className="w-4 h-4 mr-1" />
              Адміни
            </TabsTrigger>
            <TabsTrigger value="founders" className="flex-1">
              <Crown className="w-4 h-4 mr-1" />
              Засновники
            </TabsTrigger>
            <TabsTrigger value="platform" className="flex-1">
              <Server className="w-4 h-4 mr-1" />
              ⚙️ Платформа
            </TabsTrigger>
          </TabsList>
        </ScrollArea>

        <TabsContent value="global" className="mt-4">
          <GlobalModulesTab />
        </TabsContent>

        <TabsContent value="payments" className="mt-4">
          <PaymentProvidersTab />
        </TabsContent>

        <TabsContent value="buyers" className="mt-4">
          <BuyersTab />
        </TabsContent>

        <TabsContent value="admins" className="mt-4">
          <AdminsTab />
        </TabsContent>

        <TabsContent value="founders" className="mt-4">
          <FoundersTab />
        </TabsContent>

        <TabsContent value="platform" className="mt-4">
          <PlatformTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
