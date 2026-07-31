import React, { useState, useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Package,
  MapPinned,
  Plus,
  Pencil,
  Trash2,
  Copy,
  Files,
  DollarSign,
  ShoppingBag,
  CheckCircle2,
  XCircle,
  ArrowLeft,
  Users,
  Shield,
  ClipboardList,
  Ban,
  UserCheck,
  KeyRound,
  Ticket,
  Power,
  Wallet,
  Gift,
  ChevronDown,
  ChevronUp,
  Inbox,
  Check,
  Clock,
  MapPin,
  RefreshCw,
  ArrowUpFromLine,
  Megaphone,
  ToggleLeft,
  ToggleRight,
  Palette,
  MessageSquare,
  Send,
  Paperclip,
  Image,
  X,
  Settings,
  Archive,
} from "lucide-react";
import { useLocation } from "wouter";
import {
  useListProducts,
  useCreateProduct,
  useUpdateProduct,
  useDeleteProduct,
  useDuplicateProduct,
  useCloneProduct,
  useListCountries,
  useCreateCountry,
  useDeleteCountry,
  useListCities,
  useCreateCity,
  useDeleteCity,
  useListDistricts,
  useCreateDistrict,
  useDeleteDistrict,
  useGetStatsSummary,
  useGetStatsFunnel,
  useGetAdminSession,
  useAdminLogin,
  useAdminLogout,
  useListOrders,
  useListUsers,
  useListUserOrders,
  useListSupportRequests,
  useUpdateSupportRequest,
  useBanUser,
  useUnbanUser,
  useAdminRelinkUser,
  useListAdminAccounts,
  useCreateAdminAccount,
  useDeleteAdminAccount,
  useUpdateAdminAccount,
  useCheckAdminOtpEligible,
  useRequestAdminOtp,
  useVerifyAdminOtp,
  useGenerateAdminOtp,
  useGenerateOwnerPassword,
  useGetWalletSummary,
  useListDiscounts,
  useCreateDiscount,
  useUpdateDiscount,
  useDeleteDiscount,
  useGetTonAddress,
  useSetTonAddress,
  useGetTronAddress,
  useSetTronAddress,
  useGetReferralSettings,
  useSetReferralSettings,
  useGetAdminCaptcha,
  useListWithdrawals,
  useUpdateWithdrawal,
  useListFeatures,
  useSetFeature,
  useGetNewcomerQuota,
  useSetNewcomerQuota,
  useGetMaxOpenOrders,
  useSetMaxOpenOrders,
  useSendBroadcast,
  useListDeliveryRequests,
  useUpdateDeliveryRequest,
  useGetShopSettings,
  useUpdateShopSettings,
  useListConversations,
  useGetOrCreateConversation,
  useListConversationMessages,
  useSendConversationMessage,
  useDeleteConversationMessage,
  useMarkConversationRead,
  useRequestUploadUrl,
  useListGifts,
  useSendGift,
  useListProductUnits,
  useCreateProductUnit,
  useUpdateProductUnit,
  useDeleteProductUnit,
  type ConversationSummary,
  type ChatMessage,
  type ProductUnit,
  getGetShopSettingsQueryKey,
  getListWithdrawalsQueryKey,
  getListProductsQueryKey,
  getListCountriesQueryKey,
  getListCitiesQueryKey,
  getListDistrictsQueryKey,
  getListGiftsQueryKey,
  getListProductUnitsQueryKey,
} from "@workspace/api-client-react";
import type { Product, Purchase, SupportRequest, UserRecord } from "@workspace/api-client-react";
import { LocationAdminPanel, PendingPlacementsTab } from "./Placements";
import Constructor from "./Constructor";
import { applyBranding } from "../lib/branding";
import { useI18n } from "../lib/i18n";
import { useTelegramAuthContext } from "../lib/TelegramAuthContext";
import { formatPrice, storageUrl } from "../lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/** Convert a UTC ISO timestamp (e.g. from the API) to the YYYY-MM-DDTHH:mm
 * string expected by a datetime-local input, using the browser's local timezone.
 * Without this conversion, editing and re-saving an unchanged schedule would
 * shift the stored UTC time by the client's UTC offset. */
function utcToDatetimeLocal(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

const emptyForm = {
  title: "",
  description: "",
  images: "",
  price: "",
  currency: "USD",
  discountPercent: 0,
  weightGrams: "",
  widthCm: "",
  heightCm: "",
  quantityTotal: 1,
  districtId: 0,
  address: "",
  locationPhoto: "",
  lat: 0,
  lng: 0,
  isActive: true,
  qrCheckEnabled: false,
  isNewcomerEligible: false,
  scheduledAt: "",
};

export default function Admin() {
  const { t } = useI18n();
  const [, setLocation] = useLocation();
  const { data: session, isLoading: sessionLoading } = useGetAdminSession();
  const logout = useAdminLogout();

  if (sessionLoading) {
    return <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">…</div>;
  }

  if (!session?.authenticated) {
    return <AdminLogin />;
  }

  const isLocationAdmin = session.role === "location";
  const hasLocationPanel = session.role === "both";

  return (
    <div className="flex-1 flex flex-col px-4 pt-6 pb-8">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setLocation("/catalog")}
            className="w-9 h-9 flex items-center justify-center rounded-full bg-card border border-border text-foreground hover:text-primary transition-colors"
            aria-label="Back"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <h1 className="text-3xl font-display font-black tracking-tight text-primary">
            {isLocationAdmin ? t("placement.myTitle") : t("admin.title")}
          </h1>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => logout.mutate(undefined, { onSuccess: () => window.location.reload() })}
        >
          {t("admin.logout")}
        </Button>
      </div>
      {isLocationAdmin ? (
        <LocationAdminPanel />
      ) : (
      <Tabs defaultValue="products">
        <div className="overflow-x-auto pb-1">
          <TabsList className="inline-flex min-w-max w-full">
            <TabsTrigger value="products" className="flex-1">
              <Package className="w-4 h-4 mr-1" /> {t("admin.products")}
            </TabsTrigger>
            <TabsTrigger value="placements" className="flex-1">
              <MapPin className="w-4 h-4 mr-1" /> {t("admin.placements")}
            </TabsTrigger>
            {hasLocationPanel && (
              <TabsTrigger value="myplacements" className="flex-1">
                <MapPin className="w-4 h-4 mr-1" /> {t("placement.myTitle")}
              </TabsTrigger>
            )}
            <TabsTrigger value="locations" className="flex-1">
              <MapPinned className="w-4 h-4 mr-1" /> {t("admin.locations")}
            </TabsTrigger>
            {session?.isMain && (
              <TabsTrigger value="stats" className="flex-1">
                <BarChart3 className="w-4 h-4 mr-1" /> {t("admin.stats")}
              </TabsTrigger>
            )}
            {session?.isMain && (
              <TabsTrigger value="orders" className="flex-1">
                <ClipboardList className="w-4 h-4 mr-1" /> {t("admin.orders")}
              </TabsTrigger>
            )}
            {session?.isMain && (
              <TabsTrigger value="users" className="flex-1">
                <Users className="w-4 h-4 mr-1" /> {t("admin.users")}
              </TabsTrigger>
            )}
            <TabsTrigger value="support" className="flex-1">
              <Inbox className="w-4 h-4 mr-1" /> {t("admin.support")}
            </TabsTrigger>
            <TabsTrigger value="messages" className="flex-1">
              <MessageSquare className="w-4 h-4 mr-1" /> {t("admin.messages")}
            </TabsTrigger>
            <TabsTrigger value="discounts" className="flex-1">
              <Ticket className="w-4 h-4 mr-1" /> {t("admin.discounts")}
            </TabsTrigger>
            {session?.isMain && (
              <TabsTrigger value="admins" className="flex-1">
                <Shield className="w-4 h-4 mr-1" /> {t("admin.admins")}
              </TabsTrigger>
            )}
            {session?.isMain && (
              <TabsTrigger value="wallet" className="flex-1">
                <Wallet className="w-4 h-4 mr-1" /> {t("admin.wallet")}
              </TabsTrigger>
            )}
            {session?.isMain && (
              <TabsTrigger value="withdrawals" className="flex-1">
                <ArrowUpFromLine className="w-4 h-4 mr-1" /> {t("admin.withdrawals")}
              </TabsTrigger>
            )}
            {session?.isMain && (
              <TabsTrigger value="delivery" className="flex-1">
                <Package className="w-4 h-4 mr-1" /> {t("admin.delivery")}
              </TabsTrigger>
            )}
            <TabsTrigger value="referral" className="flex-1">
              <Gift className="w-4 h-4 mr-1" /> {t("admin.referral")}
            </TabsTrigger>
            {session?.isMain && (
              <TabsTrigger value="features" className="flex-1">
                <ToggleLeft className="w-4 h-4 mr-1" /> {t("admin.features")}
              </TabsTrigger>
            )}
            {session?.isMain && (
              <TabsTrigger value="broadcast" className="flex-1">
                <Megaphone className="w-4 h-4 mr-1" /> {t("admin.broadcast")}
              </TabsTrigger>
            )}
            {session?.isMain && (
              <TabsTrigger value="branding" className="flex-1">
                <Palette className="w-4 h-4 mr-1" /> {t("admin.branding")}
              </TabsTrigger>
            )}
            {session?.isMain && (
              <TabsTrigger value="settings" className="flex-1">
                <KeyRound className="w-4 h-4 mr-1" /> {t("admin.settings")}
              </TabsTrigger>
            )}
            {session?.isMain && (
              <TabsTrigger value="constructor" className="flex-1">
                <Settings className="w-4 h-4 mr-1" /> Конструктор
              </TabsTrigger>
            )}
          </TabsList>
        </div>
        <TabsContent value="products" className="mt-4">
          <ProductsTab />
        </TabsContent>
        <TabsContent value="placements" className="mt-4">
          <PendingPlacementsTab />
        </TabsContent>
        {hasLocationPanel && (
          <TabsContent value="myplacements" className="mt-4">
            <LocationAdminPanel />
          </TabsContent>
        )}
        <TabsContent value="locations" className="mt-4">
          <LocationsTab />
        </TabsContent>
        {session?.isMain && (
          <TabsContent value="stats" className="mt-4">
            <StatsTab />
          </TabsContent>
        )}
        {session?.isMain && (
          <TabsContent value="orders" className="mt-4">
            <OrdersTab />
          </TabsContent>
        )}
        {session?.isMain && (
          <TabsContent value="users" className="mt-4">
            <UsersTab />
          </TabsContent>
        )}
        <TabsContent value="support" className="mt-4">
          <SupportRequestsTab />
        </TabsContent>
        <TabsContent value="messages" className="mt-4">
          <MessagesTab />
        </TabsContent>
        <TabsContent value="discounts" className="mt-4">
          <DiscountsTab />
        </TabsContent>
        {session?.isMain && (
          <TabsContent value="admins" className="mt-4">
            <AdminsTab />
          </TabsContent>
        )}
        {session?.isMain && (
          <TabsContent value="wallet" className="mt-4">
            <WalletTab />
          </TabsContent>
        )}
        {session?.isMain && (
          <TabsContent value="withdrawals" className="mt-4">
            <WithdrawalsTab />
          </TabsContent>
        )}
        {session?.isMain && (
          <TabsContent value="delivery" className="mt-4">
            <DeliveryTab />
          </TabsContent>
        )}
        <TabsContent value="referral" className="mt-4">
          <ReferralTab />
        </TabsContent>
        {session?.isMain && (
          <TabsContent value="features" className="mt-4">
            <FeaturesTab />
          </TabsContent>
        )}
        {session?.isMain && (
          <TabsContent value="broadcast" className="mt-4">
            <BroadcastTab />
          </TabsContent>
        )}
        {session?.isMain && (
          <TabsContent value="branding" className="mt-4">
            <BrandingTab />
          </TabsContent>
        )}
        {session?.isMain && (
          <TabsContent value="settings" className="mt-4">
            <SettingsTab />
          </TabsContent>
        )}
        {session?.isMain && (
          <TabsContent value="constructor" className="mt-4">
            <Constructor />
          </TabsContent>
        )}
      </Tabs>
      )}
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1">
      <Label className="text-xs font-semibold">{label}</Label>
      {children}
      {hint ? <p className="text-[11px] text-muted-foreground leading-snug">{hint}</p> : null}
    </div>
  );
}

function ProductUnitsSection({ productId }: { productId: number }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: units, isLoading } = useListProductUnits(productId);
  const createUnit = useCreateProductUnit();
  const updateUnit = useUpdateProductUnit();
  const deleteUnit = useDeleteProductUnit();

  const [adding, setAdding] = useState(false);
  const [newAddress, setNewAddress] = useState("");
  const [newLat, setNewLat] = useState("");
  const [newLng, setNewLng] = useState("");
  const [newNote, setNewNote] = useState("");

  const handleAdd = () => {
    if (!newAddress.trim()) {
      toast({ description: "Вкажіть адресу", variant: "destructive" });
      return;
    }
    createUnit.mutate(
      {
        id: productId,
        data: {
          address: newAddress.trim(),
          lat: newLat ? Number(newLat) : undefined,
          lng: newLng ? Number(newLng) : undefined,
          placementNote: newNote.trim() || undefined,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListProductUnitsQueryKey(productId) });
          setAdding(false);
          setNewAddress("");
          setNewLat("");
          setNewLng("");
          setNewNote("");
          toast({ description: "Unit додано" });
        },
        onError: () => {
          toast({ description: "Помилка додавання unit", variant: "destructive" });
        },
      }
    );
  };

  const handleArchive = (unitId: number) => {
    if (!confirm("Архівувати цей unit?")) return;
    updateUnit.mutate(
      { id: productId, unitId, data: { status: "archived" } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListProductUnitsQueryKey(productId) });
          toast({ description: "Unit архівовано" });
        },
        onError: () => {
          toast({ description: "Помилка архівації", variant: "destructive" });
        },
      }
    );
  };

  const statusColors: Record<string, string> = {
    available: "bg-emerald-500/20 text-emerald-400",
    reserved: "bg-amber-500/20 text-amber-400",
    sold: "bg-zinc-500/20 text-zinc-400",
    archived: "bg-zinc-700/20 text-zinc-600",
  };

  return (
    <div className="space-y-3 border-t border-border/50 pt-4 mt-4">
      <div className="flex items-center justify-between">
        <p className="text-sm font-bold uppercase tracking-widest text-muted-foreground">
          Одиниці товару (Units)
        </p>
        <Button onClick={() => setAdding(!adding)} variant="outline" size="sm">
          {adding ? <X className="w-3 h-3 mr-1" /> : <Plus className="w-3 h-3 mr-1" />}
          {adding ? "Скасувати" : "Додати unit"}
        </Button>
      </div>

      {adding && (
        <div className="rounded-lg bg-muted/30 border border-border/50 p-3 space-y-2">
          <Input
            placeholder="Адреса"
            value={newAddress}
            onChange={(e) => setNewAddress(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-2">
            <Input
              type="number"
              placeholder="Latitude (опц.)"
              value={newLat}
              onChange={(e) => setNewLat(e.target.value)}
            />
            <Input
              type="number"
              placeholder="Longitude (опц.)"
              value={newLng}
              onChange={(e) => setNewLng(e.target.value)}
            />
          </div>
          <Textarea
            placeholder="Нотатка про розміщення (опціонально)"
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            rows={2}
          />
          <Button onClick={handleAdd} disabled={createUnit.isPending} size="sm" className="w-full">
            Додати
          </Button>
        </div>
      )}

      {isLoading ? (
        <p className="text-xs text-muted-foreground py-2">Завантаження…</p>
      ) : !units?.length ? (
        <p className="text-xs text-muted-foreground py-2">Немає units</p>
      ) : (
        <div className="space-y-2">
          {units.map((unit) => (
            <div
              key={unit.id}
              className="rounded-lg bg-card border border-border/50 p-2 flex items-center gap-2"
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="font-medium text-xs">{unit.address}</p>
                  <span
                    className={`text-[9px] font-black px-1.5 py-0.5 rounded ${
                      statusColors[unit.status] || statusColors.available
                    }`}
                  >
                    {unit.status.toUpperCase()}
                  </span>
                </div>
                {(unit.lat || unit.lng) && (
                  <p className="text-[10px] text-muted-foreground font-mono">
                    {unit.lat}, {unit.lng}
                  </p>
                )}
                {unit.placementNote && (
                  <p className="text-[10px] text-muted-foreground italic mt-0.5">
                    {unit.placementNote}
                  </p>
                )}
              </div>
              {unit.status === "available" && (
                <Button
                  onClick={() => handleArchive(unit.id)}
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2"
                >
                  <Archive className="w-3 h-3" />
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ProductsTab() {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: products } = useListProducts();
  const { data: districts } = useListDistricts();
  const { data: features } = useListFeatures();
  const qrFlagEnabled = features?.find((f) => f.key === "qr_check_enabled")?.enabled ?? false;
  const createProduct = useCreateProduct();
  const updateProduct = useUpdateProduct();
  const deleteProduct = useDeleteProduct();
  const duplicateProduct = useDuplicateProduct();
  const cloneProduct = useCloneProduct();

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [form, setForm] = useState(emptyForm);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: getListProductsQueryKey() });

  const openNew = () => {
    setEditing(null);
    setForm(emptyForm);
    setOpen(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setForm({
      title: p.title,
      description: p.description,
      images: p.images.join(", "),
      price: String(p.price),
      currency: p.currency,
      discountPercent: p.discountPercent ?? 0,
      weightGrams: p.weightGrams != null ? String(p.weightGrams) : "",
      widthCm: p.widthCm != null ? String(p.widthCm) : "",
      heightCm: p.heightCm != null ? String(p.heightCm) : "",
      quantityTotal: p.quantityTotal,
      districtId: p.districtId,
      address: p.address ?? "",
      locationPhoto: p.locationPhoto ?? "",
      lat: p.lat ?? 0,
      lng: p.lng ?? 0,
      isActive: p.isActive,
      qrCheckEnabled: p.qrCheckEnabled ?? false,
      isNewcomerEligible: p.isNewcomerEligible ?? false,
      scheduledAt: p.scheduledAt ? utcToDatetimeLocal(p.scheduledAt) : "",
    });
    setOpen(true);
  };

  const handleSave = () => {
    if (!/^\d+(\.\d{1,2})?$/.test(form.price) || Number(form.price) <= 0) {
      toast({ title: t("admin.f.priceInvalid"), variant: "destructive" });
      return;
    }
    const payload = {
      title: form.title,
      description: form.description,
      images: form.images
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      price: Number(form.price),
      currency: form.currency,
      discountPercent: Number(form.discountPercent),
      weightGrams: Number(form.weightGrams),
      widthCm: Number(form.widthCm),
      heightCm: Number(form.heightCm),
      quantityTotal: Number(form.quantityTotal),
      districtId: Number(form.districtId),
      address: form.address,
      locationPhoto: form.locationPhoto || undefined,
      lat: Number(form.lat),
      lng: Number(form.lng),
      isActive: form.isActive,
      qrCheckEnabled: form.qrCheckEnabled,
      isNewcomerEligible: form.isNewcomerEligible,
      scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : null,
    };
    if (editing) {
      updateProduct.mutate(
        { id: editing.id, data: payload },
        { onSuccess: () => { setOpen(false); invalidate(); } },
      );
    } else {
      createProduct.mutate(
        { data: payload },
        { onSuccess: () => { setOpen(false); invalidate(); } },
      );
    }
  };

  return (
    <div className="space-y-3">
      <Button onClick={openNew} className="w-full">
        <Plus className="w-4 h-4 mr-1" /> {t("admin.new")}
      </Button>

      <div className="space-y-2">
        {products?.map((p) => (
          <div key={p.id} className="rounded-xl bg-card border border-border/50 p-3 flex gap-3">
            <img src={storageUrl(p.images[0] ?? "")} className="w-16 h-16 rounded-lg object-cover shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="font-bold text-sm truncate">{p.title}</p>
              <p className="text-xs text-muted-foreground flex items-center gap-1 flex-wrap">
                {formatPrice(p.price)} {p.currency} · {p.quantityRemaining}/{p.quantityTotal} · {p.purchaseCount} sold
                {p.freeClaimCount != null && p.freeClaimCount > 0 && (
                  <span className="inline-flex items-center gap-0.5 bg-emerald-500/15 text-emerald-600 text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                    🎁 {p.freeClaimCount}
                  </span>
                )}
                {p.status === "draft" && p.scheduledAt && (
                  <span className="inline-flex items-center gap-0.5 bg-amber-500/15 text-amber-600 text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                    ⏰ {t("admin.scheduledBadge")} · {new Date(p.scheduledAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                  </span>
                )}
                {p.status === "draft" && !p.scheduledAt && (
                  <span className="inline-flex items-center gap-0.5 bg-zinc-500/15 text-zinc-500 text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                    Draft
                  </span>
                )}
              </p>
              <p className="text-[11px] text-muted-foreground truncate">
                {p.districtName}, {p.cityName}
              </p>
            </div>
            <div className="flex flex-col gap-1 shrink-0">
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => openEdit(p)}>
                <Pencil className="w-3.5 h-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                title={t("admin.duplicate")}
                onClick={() => duplicateProduct.mutate({ id: p.id }, { onSuccess: invalidate })}
              >
                <Copy className="w-3.5 h-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                title={t("admin.cloneDrop")}
                disabled={cloneProduct.isPending}
                onClick={() =>
                  cloneProduct.mutate(
                    { id: p.id },
                    {
                      onSuccess: (newProduct) => {
                        openEdit(newProduct);
                        toast({ title: t("admin.cloneSuccess") });
                        setTimeout(() => invalidate(), 300);
                      },
                    },
                  )
                }
              >
                <Files className="w-3.5 h-3.5" />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7 text-destructive"
                onClick={() => deleteProduct.mutate({ id: p.id }, { onSuccess: invalidate })}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        ))}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? t("admin.edit") : t("admin.new")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <Field label={t("admin.f.title")} hint={t("admin.f.titleHint")}>
              <Input placeholder={t("admin.f.title")} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
            </Field>
            <Field label={t("admin.f.description")} hint={t("admin.f.descriptionHint")}>
              <Textarea placeholder={t("admin.f.description")} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
            <Field label={t("admin.f.images")} hint={t("admin.f.imagesHint")}>
              <Input placeholder="https://…, https://…" value={form.images} onChange={(e) => setForm({ ...form, images: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("admin.f.price")} hint={t("admin.f.priceHint")}>
                <Input
                  inputMode="decimal"
                  placeholder="0.00"
                  value={form.price}
                  onChange={(e) => {
                    const v = e.target.value.replace(",", ".");
                    if (v === "" || /^\d*\.?\d{0,2}$/.test(v)) setForm({ ...form, price: v });
                  }}
                />
              </Field>
              <Field label={t("admin.f.currency")} hint={t("admin.f.currencyHint")}>
                <Input placeholder="USD" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })} />
              </Field>
              <Field label={t("admin.f.discount")} hint={t("admin.f.discountHint")}>
                <Input type="number" value={form.discountPercent} onChange={(e) => setForm({ ...form, discountPercent: Number(e.target.value) })} />
              </Field>
              <Field label={t("admin.f.quantity")} hint={t("admin.f.quantityHint")}>
                <Input type="number" value={form.quantityTotal} onChange={(e) => setForm({ ...form, quantityTotal: Number(e.target.value) })} />
              </Field>
              <Field label={t("admin.f.weight")} hint={t("admin.f.weightHint")}>
                <Input inputMode="decimal" placeholder="0" value={form.weightGrams} onChange={(e) => { const v = e.target.value.replace(",", "."); if (v === "" || /^\d*\.?\d{0,3}$/.test(v)) setForm({ ...form, weightGrams: v }); }} />
              </Field>
              <Field label={t("admin.f.width")} hint={t("admin.f.widthHint")}>
                <Input inputMode="decimal" placeholder="0" value={form.widthCm} onChange={(e) => { const v = e.target.value.replace(",", "."); if (v === "" || /^\d*\.?\d{0,3}$/.test(v)) setForm({ ...form, widthCm: v }); }} />
              </Field>
              <Field label={t("admin.f.height")} hint={t("admin.f.heightHint")}>
                <Input inputMode="decimal" placeholder="0" value={form.heightCm} onChange={(e) => { const v = e.target.value.replace(",", "."); if (v === "" || /^\d*\.?\d{0,3}$/.test(v)) setForm({ ...form, heightCm: v }); }} />
              </Field>
            </div>
            <Field label={t("admin.f.district")} hint={t("admin.f.districtHint")}>
              <Select value={form.districtId ? String(form.districtId) : ""} onValueChange={(v) => setForm({ ...form, districtId: Number(v) })}>
                <SelectTrigger>
                  <SelectValue placeholder={t("admin.f.district")} />
                </SelectTrigger>
                <SelectContent>
                  {districts?.map((d) => (
                    <SelectItem key={d.id} value={String(d.id)}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label={t("admin.f.address")} hint={t("admin.f.addressHint")}>
              <Input placeholder={t("admin.f.address")} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </Field>
            <Field label={t("admin.f.locationPhoto")} hint={t("admin.f.locationPhotoHint")}>
              <Input placeholder="https://…" value={form.locationPhoto} onChange={(e) => setForm({ ...form, locationPhoto: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("admin.f.lat")} hint={t("admin.f.latHint")}>
                <Input type="number" value={form.lat} onChange={(e) => setForm({ ...form, lat: Number(e.target.value) })} />
              </Field>
              <Field label={t("admin.f.lng")} hint={t("admin.f.lngHint")}>
                <Input type="number" value={form.lng} onChange={(e) => setForm({ ...form, lng: Number(e.target.value) })} />
              </Field>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border/50 p-3">
              <div className="pr-3">
                <span className="text-sm font-medium">{t("admin.f.active")}</span>
                <p className="text-[11px] text-muted-foreground leading-snug">{t("admin.f.activeHint")}</p>
              </div>
              <Switch checked={form.isActive} onCheckedChange={(v) => setForm({ ...form, isActive: v })} />
            </div>
            {qrFlagEnabled && (
              <div className="flex items-center justify-between rounded-lg border border-border/50 p-3">
                <div className="pr-3">
                  <span className="text-sm font-medium">{t("admin.f.qr")}</span>
                  <p className="text-[11px] text-muted-foreground leading-snug">{t("admin.f.qrHint")}</p>
                </div>
                <Switch checked={form.qrCheckEnabled} onCheckedChange={(v) => setForm({ ...form, qrCheckEnabled: v })} />
              </div>
            )}
            <div className="flex items-center justify-between rounded-lg border border-border/50 p-3">
              <div className="pr-3">
                <span className="text-sm font-medium">{t("admin.f.newcomer")}</span>
                <p className="text-[11px] text-muted-foreground leading-snug">{t("admin.f.newcomerHint")}</p>
              </div>
              <Switch checked={form.isNewcomerEligible} onCheckedChange={(v) => setForm({ ...form, isNewcomerEligible: v })} />
            </div>
            {/* Only show scheduling for new products or products not yet published */}
            {(!editing || editing.status !== "published") && (
              <Field label={t("admin.f.scheduledAt")} hint={t("admin.f.scheduledAtHint")}>
                <Input
                  type="datetime-local"
                  value={form.scheduledAt}
                  onChange={(e) => setForm({ ...form, scheduledAt: e.target.value })}
                />
              </Field>
            )}

            {editing && <ProductUnitsSection productId={editing.id} />}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t("admin.cancel")}
            </Button>
            <Button onClick={handleSave}>{t("admin.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function LocationsTab() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { data: countries } = useListCountries();
  const { data: cities } = useListCities();
  const { data: districts } = useListDistricts();

  const createCountry = useCreateCountry();
  const deleteCountry = useDeleteCountry();
  const createCity = useCreateCity();
  const deleteCity = useDeleteCity();
  const createDistrict = useCreateDistrict();
  const deleteDistrict = useDeleteDistrict();

  const [countryName, setCountryName] = useState("");
  const [cityName, setCityName] = useState("");
  const [cityCountryId, setCityCountryId] = useState("");
  const [districtName, setDistrictName] = useState("");
  const [districtCityId, setDistrictCityId] = useState("");

  const invalidateCountries = () => queryClient.invalidateQueries({ queryKey: getListCountriesQueryKey() });
  const invalidateCities = () => queryClient.invalidateQueries({ queryKey: getListCitiesQueryKey() });
  const invalidateDistricts = () => queryClient.invalidateQueries({ queryKey: getListDistrictsQueryKey() });

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="font-bold text-sm">{t("admin.countries")}</p>
        <div className="flex gap-2">
          <Input placeholder="Name" value={countryName} onChange={(e) => setCountryName(e.target.value)} />
          <Button
            onClick={() => {
              if (!countryName.trim()) return;
              createCountry.mutate({ data: { name: countryName } }, { onSuccess: () => { setCountryName(""); invalidateCountries(); } });
            }}
          >
            {t("admin.addCountry")}
          </Button>
        </div>
        <div className="space-y-1">
          {countries?.map((c) => (
            <div key={c.id} className="flex items-center justify-between rounded-lg bg-card border border-border/50 px-3 py-2">
              <span className="text-sm">{c.name}</span>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive" onClick={() => deleteCountry.mutate({ id: c.id }, { onSuccess: invalidateCountries })}>
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <p className="font-bold text-sm">{t("admin.cities")}</p>
        <div className="flex gap-2">
          <Select value={cityCountryId} onValueChange={setCityCountryId}>
            <SelectTrigger className="w-[110px]">
              <SelectValue placeholder="Country" />
            </SelectTrigger>
            <SelectContent>
              {countries?.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input placeholder="Name" value={cityName} onChange={(e) => setCityName(e.target.value)} />
          <Button
            onClick={() => {
              if (!cityName.trim() || !cityCountryId) return;
              createCity.mutate(
                { data: { name: cityName, countryId: Number(cityCountryId) } },
                { onSuccess: () => { setCityName(""); invalidateCities(); } },
              );
            }}
          >
            {t("admin.addCity")}
          </Button>
        </div>
        <div className="space-y-1">
          {cities?.map((c) => (
            <div key={c.id} className="flex items-center justify-between rounded-lg bg-card border border-border/50 px-3 py-2">
              <span className="text-sm">
                {c.name} <span className="text-muted-foreground text-xs">({countries?.find((x) => x.id === c.countryId)?.name})</span>
              </span>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive" onClick={() => deleteCity.mutate({ id: c.id }, { onSuccess: invalidateCities })}>
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <p className="font-bold text-sm">{t("admin.districts")}</p>
        <div className="flex gap-2">
          <Select value={districtCityId} onValueChange={setDistrictCityId}>
            <SelectTrigger className="w-[110px]">
              <SelectValue placeholder="City" />
            </SelectTrigger>
            <SelectContent>
              {cities?.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input placeholder="Name" value={districtName} onChange={(e) => setDistrictName(e.target.value)} />
          <Button
            onClick={() => {
              if (!districtName.trim() || !districtCityId) return;
              createDistrict.mutate(
                { data: { name: districtName, cityId: Number(districtCityId) } },
                { onSuccess: () => { setDistrictName(""); invalidateDistricts(); } },
              );
            }}
          >
            {t("admin.addDistrict")}
          </Button>
        </div>
        <div className="space-y-1">
          {districts?.map((d) => (
            <div key={d.id} className="flex items-center justify-between rounded-lg bg-card border border-border/50 px-3 py-2">
              <span className="text-sm">
                {d.name} <span className="text-muted-foreground text-xs">({cities?.find((x) => x.id === d.cityId)?.name})</span>
              </span>
              <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive" onClick={() => deleteDistrict.mutate({ id: d.id }, { onSuccess: invalidateDistricts })}>
                <Trash2 className="w-3.5 h-3.5" />
              </Button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

type FunnelDays = "7" | "30" | "all";

function FunnelPanel() {
  const { t } = useI18n();
  const [days, setDays] = React.useState<FunnelDays>("7");
  const { data: funnel } = useGetStatsFunnel({ days });

  const stages = funnel
    ? [
        { label: t("admin.funnelViews"), count: funnel.stages.views, color: "bg-blue-400" },
        { label: t("admin.funnelPaymentStarted"), count: funnel.stages.paymentStarted, color: "bg-yellow-400" },
        { label: t("admin.funnelPaid"), count: funnel.stages.paid, color: "bg-green-400" },
        { label: t("admin.funnelRevealed"), count: funnel.stages.locationRevealed, color: "bg-purple-400" },
      ]
    : [];

  const maxCount = stages.reduce((m, s) => Math.max(m, s.count), 1);

  const convPct = (a: number, b: number) =>
    b === 0 ? 0 : Math.round((a / b) * 100);

  return (
    <div className="rounded-xl bg-card border border-border/50 p-4 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <p className="font-bold text-sm">{t("admin.funnelTitle")}</p>
        <div className="flex gap-1">
          {(["7", "30", "all"] as FunnelDays[]).map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={`px-2 py-0.5 text-xs rounded-md border transition-colors ${
                days === d
                  ? "bg-primary text-primary-foreground border-primary"
                  : "border-border/60 text-muted-foreground hover:border-primary/50"
              }`}
            >
              {d === "7" ? t("admin.funnelDays7") : d === "30" ? t("admin.funnelDays30") : t("admin.funnelDaysAll")}
            </button>
          ))}
        </div>
      </div>

      {!funnel ? null : funnel.stages.views === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-4">{t("admin.funnelNoData")}</p>
      ) : (
        <>
          <div className="space-y-2">
            {stages.map((stage, i) => (
              <div key={stage.label} className="space-y-0.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">{stage.label}</span>
                  <span className="font-mono font-semibold">{stage.count.toLocaleString()}</span>
                </div>
                <div className="h-2 rounded-full bg-muted overflow-hidden">
                  <div
                    className={`h-full rounded-full ${stage.color} transition-all`}
                    style={{ width: `${(stage.count / maxCount) * 100}%` }}
                  />
                </div>
                {i > 0 && stages[i - 1].count > 0 && (
                  <p className="text-[10px] text-muted-foreground text-right">
                    {t("admin.funnelConversion").replace("{p}", String(convPct(stage.count, stages[i - 1].count)))}
                  </p>
                )}
              </div>
            ))}
          </div>

          {funnel.perProduct.length > 0 && (
            <div>
              <p className="text-xs font-bold mb-1.5 text-muted-foreground uppercase tracking-wide">
                {t("admin.funnelPerProduct")}
              </p>
              <div className="space-y-1.5">
                {funnel.perProduct.map((p) => {
                  const startedPct = convPct(p.paymentStarted, p.views);
                  const paidPct = convPct(p.paid, p.views);
                  return (
                    <div
                      key={p.id}
                      className="rounded-lg bg-muted/40 px-2.5 py-1.5 text-xs space-y-0.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="truncate max-w-[60%] font-medium">{p.title}</span>
                        <span className="font-mono text-primary font-semibold shrink-0 ml-2">
                          {paidPct}% paid
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <span>{p.views}v</span>
                        <span>→</span>
                        <span>{p.paymentStarted}s ({startedPct}%)</span>
                        <span>→</span>
                        <span>{p.paid}p ({paidPct}%)</span>
                        <span>→</span>
                        <span>{p.locationRevealed}r</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function StatsTab() {
  const { t } = useI18n();
  const { data: stats } = useGetStatsSummary();

  if (!stats) return null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <StatCard icon={<DollarSign className="w-5 h-5" />} label={t("admin.revenue")} value={`$${formatPrice(stats.totalRevenue)}`} />
        <StatCard icon={<ShoppingBag className="w-5 h-5" />} label={t("admin.sales")} value={String(stats.totalSales)} />
        <StatCard icon={<CheckCircle2 className="w-5 h-5" />} label={t("admin.active")} value={String(stats.activeProducts)} />
        <StatCard icon={<XCircle className="w-5 h-5" />} label={t("admin.soldOut")} value={String(stats.soldOutProducts)} />
        {stats.freeClaimsCount > 0 && (
          <StatCard icon={<Gift className="w-5 h-5" />} label={t("admin.freeClaims")} value={String(stats.freeClaimsCount)} />
        )}
      </div>

      <FunnelPanel />

      <div>
        <p className="font-bold text-sm mb-2">{t("admin.topProducts")}</p>
        <div className="space-y-1.5">
          {stats.topProducts.map((p, i) => (
            <div key={p.id} className="flex items-center justify-between rounded-lg bg-card border border-border/50 px-3 py-2">
              <span className="text-sm">
                <span className="text-primary font-bold mr-2">#{i + 1}</span>
                {p.title}
              </span>
              <span className="text-xs font-mono text-muted-foreground">{p.purchaseCount} sold</span>
            </div>
          ))}
        </div>
      </div>

      <div>
        <p className="font-bold text-sm mb-2">{t("admin.salesByDistrict")}</p>
        <div className="space-y-1.5">
          {stats.salesByDistrict.map((d, i) => (
            <div key={i} className="flex items-center justify-between rounded-lg bg-card border border-border/50 px-3 py-2">
              <span className="text-sm">
                {d.districtName}, {d.cityName}
              </span>
              <span className="text-xs font-mono text-muted-foreground">
                {d.sales} sold · ${formatPrice(d.revenue)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function OrdersTab() {
  const { t } = useI18n();
  const { data: orders, isLoading } = useListOrders();
  if (isLoading) return <p className="text-sm text-muted-foreground text-center py-8">{t("admin.loading")}</p>;
  if (!orders?.length) return <p className="text-sm text-muted-foreground text-center py-8">{t("admin.noOrders")}</p>;
  return (
    <div className="space-y-2">
      {orders.map((o) => (
        <div key={o.id} className="rounded-xl bg-card border border-border/50 px-3 py-2 flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold truncate max-w-[60%]">{o.productTitle}</span>
            <span className="text-xs font-mono text-primary">{o.currency} {formatPrice(o.pricePaid)}</span>
          </div>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {o.buyerFirstName ?? o.buyerUsername ? `@${o.buyerUsername ?? ""} ${o.buyerFirstName ?? ""}`.trim() : t("admin.anonymous")}
            </span>
            <span>{new Date(o.createdAt).toLocaleString()}</span>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Small status badge for a user's purchase row. */
function PurchaseStatusBadge({ status }: { status: Purchase["status"] }) {
  const { t } = useI18n();
  if (status === "paid") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500">
        <CheckCircle2 className="w-3 h-3" /> {t("purchases.paid")}
      </span>
    );
  }
  if (status === "expired") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
        <XCircle className="w-3 h-3" /> {t("purchases.expired")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500">
      <Clock className="w-3 h-3" /> {t("purchases.awaiting")}
    </span>
  );
}

/** A copyable identifier row (label + value) for payment reconciliation. */
function CopyableField({ label, value }: { label: string; value: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        navigator.clipboard?.writeText(value).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        });
      }}
      className="flex items-center gap-1.5 max-w-full text-left"
      title={value}
    >
      <span className="text-[10px] text-muted-foreground shrink-0">{label}:</span>
      <span className="font-mono text-[10px] text-foreground truncate">{value}</span>
      {copied ? (
        <Check className="w-3 h-3 shrink-0 text-emerald-500" />
      ) : (
        <Copy className="w-3 h-3 shrink-0 text-muted-foreground" />
      )}
    </button>
  );
}

/** The expandable list of a single user's purchases (lazy-loaded on expand). */
function GiftButton({ telegramId }: { telegramId: number }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: products } = useListProducts();
  const sendGift = useSendGift();

  const [open, setOpen] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState<number | null>(null);
  const [message, setMessage] = useState("");

  const handleSend = () => {
    if (!selectedProductId) {
      toast({ description: "Оберіть товар", variant: "destructive" });
      return;
    }
    sendGift.mutate(
      {
        data: {
          productId: selectedProductId,
          recipientTelegramId: telegramId,
          message: message.trim() || undefined,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListGiftsQueryKey() });
          setOpen(false);
          setSelectedProductId(null);
          setMessage("");
          toast({ description: "Подарунок надіслано!" });
        },
        onError: () => {
          toast({ description: "Помилка надсилання подарунку", variant: "destructive" });
        },
      }
    );
  };

  const availableProducts = products?.filter((p) => p.quantityRemaining > 0 && p.isActive);

  return (
    <>
      <Button
        size="sm"
        variant="outline"
        className="w-full h-7 text-xs"
        onClick={() => setOpen(true)}
      >
        <Gift className="w-3.5 h-3.5 mr-1.5" />
        Подарувати товар
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Надіслати подарунок</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-bold">Товар</label>
              <Select
                value={selectedProductId ? String(selectedProductId) : ""}
                onValueChange={(v) => setSelectedProductId(Number(v))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Оберіть товар..." />
                </SelectTrigger>
                <SelectContent>
                  {availableProducts?.map((p) => (
                    <SelectItem key={p.id} value={String(p.id)}>
                      {p.title} ({p.quantityRemaining} доступно)
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-bold">Повідомлення (опціонально)</label>
              <Textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Додайте особисте повідомлення..."
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Скасувати
            </Button>
            <Button onClick={handleSend} disabled={sendGift.isPending}>
              Надіслати подарунок
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function UserPurchases({ telegramId }: { telegramId: number }) {
  const { t } = useI18n();
  const { data: purchases, isLoading } = useListUserOrders(telegramId);
  if (isLoading) return <p className="text-xs text-muted-foreground py-2">{t("admin.loading")}</p>;
  if (!purchases?.length) return <p className="text-xs text-muted-foreground py-2">{t("admin.userNoPurchases")}</p>;
  return (
    <div className="space-y-2.5 border-t border-border/50 pt-2">
      {purchases.map((p) => (
        <div key={`${p.status}-${p.id}`} className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0 flex-1">
              <p className="font-medium truncate">{p.productTitle}</p>
              <p className="text-[10px] text-muted-foreground">{new Date(p.createdAt).toLocaleString()}</p>
            </div>
            <span className="font-mono text-primary shrink-0">{p.currency} {formatPrice(Number(p.amount))}</span>
            <PurchaseStatusBadge status={p.status} />
          </div>
          {(p.code || p.amountUsdt != null || p.txHash) && (
            <div className="flex flex-col gap-0.5 rounded-lg bg-muted/50 px-2 py-1.5">
              {p.code && <CopyableField label={t("admin.purchaseCode")} value={p.code} />}
              {p.amountUsdt != null && (
                <CopyableField
                  label={t("admin.purchaseExact")}
                  value={`${p.amountUsdt} USDT${p.network ? ` (${p.network.toUpperCase()})` : ""}`}
                />
              )}
              {p.txHash && <CopyableField label={t("admin.purchaseTx")} value={p.txHash} />}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function UserRow({ u }: { u: UserRecord }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const ban = useBanUser();
  const unban = useUnbanUser();
  const relinkUser = useAdminRelinkUser();
  const getOrCreateConv = useGetOrCreateConversation();
  const [banReasonValue, setBanReasonValue] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [relinkIdValue, setRelinkIdValue] = useState("");
  const [relinkError, setRelinkError] = useState("");
  const [relinkDone, setRelinkDone] = useState(false);
  const [relinkConfirm, setRelinkConfirm] = useState(false);
  const [chatConv, setChatConv] = useState<ConversationSummary | null>(null);

  return (
    <div className={`rounded-xl border px-3 py-2 flex flex-col gap-2 ${u.isBanned ? "bg-destructive/10 border-destructive/40" : "bg-card border-border/50"}`}>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          className="flex-1 min-w-0 text-left"
          onClick={() => setExpanded((v) => !v)}
        >
          <p className="text-sm font-bold truncate flex items-center gap-1">
            {expanded ? <ChevronUp className="w-3.5 h-3.5 shrink-0" /> : <ChevronDown className="w-3.5 h-3.5 shrink-0" />}
            {u.firstName ?? ""} {u.lastName ?? ""}
            {u.username && <span className="text-muted-foreground font-normal ml-1">@{u.username}</span>}
          </p>
          <p className="text-[11px] font-mono text-muted-foreground pl-4">
            ID: {u.telegramId}
            {u.orderCount != null && u.orderCount > 0 && (
              <span className="ml-2 text-primary font-bold">🎯 {u.orderCount} drop{u.orderCount !== 1 ? "s" : ""}</span>
            )}
          </p>
          {u.isBanned && u.bannedReason && (
            <p className="text-xs text-destructive mt-0.5 pl-4">{t("admin.banReason")}: {u.bannedReason}</p>
          )}
        </button>
        {u.isBanned ? (
          <Button size="sm" variant="outline" className="shrink-0 text-xs"
            disabled={unban.isPending}
            onClick={() => unban.mutate({ telegramId: u.telegramId }, { onSuccess: () => queryClient.invalidateQueries() })}>
            <UserCheck className="w-3 h-3 mr-1" /> {t("admin.unban")}
          </Button>
        ) : (
          <Button size="sm" variant="destructive" className="shrink-0 text-xs"
            disabled={ban.isPending}
            onClick={() => ban.mutate({ telegramId: u.telegramId, data: { reason: banReasonValue } }, { onSuccess: () => queryClient.invalidateQueries() })}>
            <Ban className="w-3 h-3 mr-1" /> {t("admin.ban")}
          </Button>
        )}
      </div>
      {!u.isBanned && (
        <Input
          className="h-7 text-xs"
          placeholder={t("admin.banReasonPlaceholder")}
          value={banReasonValue}
          onChange={(e) => setBanReasonValue(e.target.value)}
        />
      )}
      {expanded && (
        <>
          <UserPurchases telegramId={u.telegramId} />
          <GiftButton telegramId={u.telegramId} />
          {chatConv ? (
            <div className="border border-primary/20 rounded-xl px-3 py-3 bg-primary/5">
              <ConversationThread
                conv={chatConv}
                onBack={() => setChatConv(null)}
                onRefetchList={() => {}}
                compact
              />
            </div>
          ) : (
            <Button
              size="sm"
              variant="outline"
              className="w-full h-7 text-xs"
              disabled={getOrCreateConv.isPending}
              onClick={() =>
                getOrCreateConv.mutate(
                  { userId: u.telegramId },
                  { onSuccess: (conv) => setChatConv(conv as ConversationSummary) },
                )
              }
            >
              <MessageSquare className="w-3.5 h-3.5 mr-1.5" />
              {t("admin.messageUser")}
            </Button>
          )}
          {/* Admin relink — main admin only, but we always show it and let the backend reject */}
          <div className="border border-amber-500/30 rounded-xl px-3 py-2 space-y-2 bg-amber-500/5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-amber-500">
              {t("security.relinkTelegram")}
            </p>
            {relinkDone ? (
              <p className="text-xs text-emerald-400 font-medium">{t("security.relinkSuccess")}</p>
            ) : (
              <div className="flex gap-2 items-start flex-col">
                <Input
                  className="h-7 text-xs font-mono"
                  type="number"
                  placeholder={t("security.newTelegramId")}
                  value={relinkIdValue}
                  onChange={(e) => { setRelinkIdValue(e.target.value); setRelinkConfirm(false); setRelinkError(""); }}
                />
                {relinkError && <p className="text-xs text-destructive">{relinkError}</p>}
                {relinkConfirm && (
                  <p className="text-xs text-amber-500 font-medium">
                    ⚠️ {t("security.relinkConfirmWarning")}
                  </p>
                )}
                <Button
                  size="sm"
                  variant={relinkConfirm ? "destructive" : "outline"}
                  className="h-7 text-xs"
                  disabled={relinkUser.isPending || !relinkIdValue}
                  onClick={() => {
                    const newId = parseInt(relinkIdValue.trim(), 10);
                    if (isNaN(newId) || newId <= 0) { setRelinkError(t("security.invalidTelegramId")); return; }
                    if (!relinkConfirm) { setRelinkConfirm(true); return; }
                    setRelinkError("");
                    relinkUser.mutate(
                      { telegramId: u.telegramId, data: { newTelegramId: newId } },
                      {
                        onSuccess: () => { setRelinkDone(true); queryClient.invalidateQueries(); },
                        onError: (err: unknown) => {
                          const code = (err as { data?: { code?: string } })?.data?.code;
                          setRelinkError(code === "already_linked" ? t("security.alreadyLinked") : t("security.relinkError"));
                          setRelinkConfirm(false);
                        },
                      },
                    );
                  }}
                >
                  {relinkConfirm ? t("security.relinkConfirmButton") : t("security.relinkButton")}
                </Button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function GiftsSubTab() {
  const { data: gifts, isLoading } = useListGifts();

  if (isLoading) {
    return <p className="text-sm text-muted-foreground text-center py-8">Завантаження…</p>;
  }

  if (!gifts?.length) {
    return (
      <div className="rounded-xl bg-card border border-border/50 p-6 text-center">
        <Gift className="w-12 h-12 text-muted-foreground/40 mx-auto mb-3" />
        <p className="text-sm text-muted-foreground">Ще немає відправлених подарунків</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {gifts.map((gift) => (
        <div
          key={gift.id}
          className="rounded-xl bg-card border border-border/50 p-3 flex items-center gap-3"
        >
          <Gift className="w-5 h-5 text-primary shrink-0" />
          <div className="flex-1 min-w-0">
            <p className="font-semibold text-sm">
              Товар #{gift.productId}
              {gift.unitId && ` (Unit #${gift.unitId})`}
            </p>
            <p className="text-xs text-muted-foreground">
              Отримувач: {gift.recipientTelegramId}
            </p>
            {gift.message && (
              <p className="text-xs text-muted-foreground italic mt-1">"{gift.message}"</p>
            )}
            <p className="text-[10px] text-muted-foreground font-mono mt-1">
              {new Date(gift.createdAt).toLocaleString()}
            </p>
          </div>
          <div className="shrink-0">
            {gift.acknowledged ? (
              <span className="text-[9px] font-black px-2 py-1 rounded bg-emerald-500/20 text-emerald-400">
                ✓ ВІДКРИТО
              </span>
            ) : (
              <span className="text-[9px] font-black px-2 py-1 rounded bg-amber-500/20 text-amber-400">
                ОЧІКУЄ
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function UsersTab() {
  const { t } = useI18n();
  const { data: users, isLoading } = useListUsers();

  return (
    <Tabs defaultValue="users" className="w-full">
      <TabsList>
        <TabsTrigger value="users">Користувачі</TabsTrigger>
        <TabsTrigger value="gifts">Подарунки</TabsTrigger>
      </TabsList>
      <TabsContent value="users" className="mt-4">
        {isLoading ? (
          <p className="text-sm text-muted-foreground text-center py-8">{t("admin.loading")}</p>
        ) : !users?.length ? (
          <p className="text-sm text-muted-foreground text-center py-8">{t("admin.noUsers")}</p>
        ) : (
          <div className="space-y-2">
            {users.map((u) => (
              <UserRow key={u.telegramId} u={u} />
            ))}
          </div>
        )}
      </TabsContent>
      <TabsContent value="gifts" className="mt-4">
        <GiftsSubTab />
      </TabsContent>
    </Tabs>
  );
}

const ADMIN_ALLOWED_IMG_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp"];
const ADMIN_ALLOWED_FILE_TYPES = [...ADMIN_ALLOWED_IMG_TYPES, "application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
const ADMIN_MAX_SIZE = 10 * 1024 * 1024;

function ConversationThread({
  conv,
  onBack,
  onRefetchList,
  compact = false,
}: {
  conv: ConversationSummary;
  onBack: () => void;
  onRefetchList: () => void;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const [text, setText] = useState("");
  const [attachmentUrl, setAttachmentUrl] = useState<string | null>(null);
  const [attachmentType, setAttachmentType] = useState<"image" | "file" | null>(null);
  const [attachmentName, setAttachmentName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const { data: messages = [], refetch: refetchMessages } = useListConversationMessages(conv.id);
  const sendMsg = useSendConversationMessage();
  const deleteMsg = useDeleteConversationMessage();
  const markRead = useMarkConversationRead();
  const requestUpload = useRequestUploadUrl();

  useEffect(() => {
    const id = setInterval(refetchMessages, 30000);
    return () => clearInterval(id);
  }, [refetchMessages]);

  useEffect(() => {
    if (conv.unreadByAdmin > 0) {
      markRead.mutate({ id: conv.id }, { onSuccess: () => onRefetchList() });
    }
  }, [conv.id]);

  useEffect(() => {
    if (messages.length) bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!e.target.files) return;
    e.target.value = "";
    if (!file) return;
    if (!ADMIN_ALLOWED_FILE_TYPES.includes(file.type)) {
      toast({ description: t("inbox.fileTypeError"), variant: "destructive" });
      return;
    }
    if (file.size > ADMIN_MAX_SIZE) {
      toast({ description: t("inbox.fileSizeError"), variant: "destructive" });
      return;
    }
    setUploading(true);
    try {
      const result = await new Promise<{ uploadURL: string; objectPath: string }>((resolve, reject) => {
        requestUpload.mutate(
          { data: { name: file.name, size: file.size, contentType: file.type, prefix: "messages/" } },
          {
            onSuccess: (data) => resolve(data as { uploadURL: string; objectPath: string }),
            onError: reject,
          },
        );
      });
      const uploadRes = await fetch(result.uploadURL, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      if (!uploadRes.ok) throw new Error("Upload failed");
      setAttachmentUrl(result.objectPath);
      setAttachmentType(ADMIN_ALLOWED_IMG_TYPES.includes(file.type) ? "image" : "file");
      setAttachmentName(file.name);
    } catch {
      toast({ description: t("inbox.uploadError"), variant: "destructive" });
    } finally {
      setUploading(false);
    }
  };

  const clearAttachment = () => { setAttachmentUrl(null); setAttachmentType(null); setAttachmentName(null); };

  const handleSend = () => {
    if (!text.trim() && !attachmentUrl) return;
    sendMsg.mutate(
      { id: conv.id, data: { body: text.trim() || undefined, attachmentUrl: attachmentUrl ?? undefined, attachmentType: attachmentType ?? undefined } },
      {
        onSuccess: () => {
          setText(""); clearAttachment();
          refetchMessages();
          setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: "smooth" }), 100);
        },
        onError: () => toast({ description: t("inbox.sendError"), variant: "destructive" }),
      },
    );
  };

  const threadHeight = compact ? "340px" : "calc(100vh - 220px)";

  return (
    <div className="flex flex-col" style={{ height: threadHeight }}>
      <div className="flex items-center gap-3 pb-3 border-b border-border/50 shrink-0">
        <button type="button" onClick={onBack} className="text-muted-foreground hover:text-foreground">
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <p className="font-semibold text-sm">
            {conv.firstName ?? conv.username ?? `User #${conv.userId}`}
          </p>
          {conv.username && <p className="text-xs text-muted-foreground">@{conv.username}</p>}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-3 space-y-3 min-h-0">
        {messages.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-8">{t("admin.noMessages")}</p>
        ) : (
          messages.map((msg: ChatMessage) => {
            const isAdmin = msg.senderRole === "admin";
            const isDeleted = !!msg.deletedAt;
            return (
              <div key={msg.id} className={`flex gap-2 ${isAdmin ? "flex-row-reverse" : "flex-row"} items-end group`}>
                <div
                  className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm space-y-1 ${
                    isAdmin
                      ? "bg-primary text-primary-foreground rounded-br-sm"
                      : "bg-card border border-border/50 text-foreground rounded-bl-sm"
                  } ${isDeleted ? "opacity-40 italic" : ""}`}
                >
                  {isDeleted ? (
                    <p className="text-xs">{t("inbox.deleted")}</p>
                  ) : (
                    <>
                      {msg.body && <p className="leading-relaxed whitespace-pre-wrap break-words">{msg.body}</p>}
                      {msg.attachmentUrl && msg.attachmentType === "image" && (
                        <img
                          src={storageUrl(msg.attachmentUrl)}
                          alt=""
                          className="rounded-lg max-w-full max-h-48 object-contain cursor-pointer"
                          onClick={() => window.open(storageUrl(msg.attachmentUrl!), "_blank")}
                        />
                      )}
                      {msg.attachmentUrl && msg.attachmentType === "file" && (
                        <a href={storageUrl(msg.attachmentUrl)} target="_blank" rel="noopener noreferrer" className="underline text-xs">
                          📎 {t("inbox.fileAttachment")}
                        </a>
                      )}
                    </>
                  )}
                  <p className={`text-[10px] ${isAdmin ? "text-primary-foreground/60" : "text-muted-foreground"}`}>
                    {new Date(msg.createdAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
                {!isDeleted && (
                  <button
                    type="button"
                    onClick={() => deleteMsg.mutate({ id: conv.id, messageId: msg.id }, { onSuccess: () => refetchMessages() })}
                    className="opacity-0 group-hover:opacity-100 transition-opacity text-muted-foreground hover:text-destructive p-1 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-border/50 pt-3 space-y-2 shrink-0">
        {attachmentUrl && (
          <div className="flex items-center gap-2 bg-primary/10 rounded-lg px-3 py-1.5">
            {attachmentType === "image" ? <Image className="w-3.5 h-3.5 text-primary shrink-0" /> : <Paperclip className="w-3.5 h-3.5 text-primary shrink-0" />}
            <p className="text-xs text-primary flex-1 truncate">{attachmentName}</p>
            <button type="button" onClick={clearAttachment} className="text-muted-foreground hover:text-foreground">
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
        <div className="flex gap-2 items-end">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading || !!attachmentUrl}
            className="shrink-0 w-9 h-9 flex items-center justify-center rounded-xl border border-border/50 text-muted-foreground hover:text-primary hover:border-primary/50 transition-colors disabled:opacity-40"
            title={t("inbox.attach")}
          >
            {uploading ? <span className="text-[9px] font-bold animate-pulse">···</span> : <Paperclip className="w-4 h-4" />}
          </button>
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t("inbox.placeholder")}
            className="flex-1 min-h-[36px] max-h-32 resize-none text-sm py-2"
            rows={1}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
          />
          <Button onClick={handleSend} size="icon" className="shrink-0 w-9 h-9" disabled={(!text.trim() && !attachmentUrl) || sendMsg.isPending}>
            <Send className="w-4 h-4" />
          </Button>
        </div>
        <input ref={fileInputRef} type="file" accept={ADMIN_ALLOWED_FILE_TYPES.join(",")} className="hidden" onChange={handleFileChange} />
      </div>
    </div>
  );
}

function MessagesTab() {
  const { t } = useI18n();
  const [selectedConv, setSelectedConv] = useState<ConversationSummary | null>(null);
  const [filterJobApp, setFilterJobApp] = useState(false);

  const { data: conversations = [], refetch: refetchConvs } = useListConversations();

  useEffect(() => {
    const id = setInterval(refetchConvs, 30000);
    return () => clearInterval(id);
  }, [refetchConvs]);

  if (selectedConv) {
    return (
      <ConversationThread
        conv={selectedConv}
        onBack={() => { setSelectedConv(null); refetchConvs(); }}
        onRefetchList={refetchConvs}
      />
    );
  }

  const visible = filterJobApp
    ? conversations.filter((c: ConversationSummary) => c.type === "job_application")
    : conversations;

  const jobAppCount = conversations.filter((c: ConversationSummary) => c.type === "job_application").length;

  return (
    <div className="space-y-3">
      {jobAppCount > 0 && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setFilterJobApp(false)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${!filterJobApp ? "bg-primary text-primary-foreground" : "bg-card border border-border/50 text-muted-foreground hover:text-foreground"}`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setFilterJobApp(true)}
            className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-bold transition-colors ${filterJobApp ? "bg-primary text-primary-foreground" : "bg-card border border-border/50 text-muted-foreground hover:text-foreground"}`}
          >
            💼 Job Applications
            <span className="opacity-70">({jobAppCount})</span>
          </button>
        </div>
      )}

      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-8">{t("admin.messagesEmpty")}</p>
      ) : (
        <div className="space-y-2">
          {visible.map((conv: ConversationSummary) => (
            <button
              key={conv.id}
              type="button"
              onClick={() => setSelectedConv(conv)}
              className="w-full text-left bg-card border border-border/50 rounded-xl px-4 py-3 hover:border-primary/50 transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-full bg-primary/15 flex items-center justify-center text-primary shrink-0 text-base">
                  {conv.type === "job_application" ? "💼" : <Users className="w-4 h-4" />}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-sm truncate">
                    {conv.firstName ?? conv.username ?? `User #${conv.userId}`}
                    {conv.username && (
                      <span className="text-muted-foreground font-normal ml-1 text-xs">@{conv.username}</span>
                    )}
                    {conv.type === "job_application" && (
                      <span className="ml-2 text-[9px] font-bold uppercase tracking-widest text-amber-400 bg-amber-400/10 px-1.5 py-0.5 rounded-full">
                        Job App
                      </span>
                    )}
                  </p>
                  {conv.lastMessagePreview && (
                    <p className="text-xs text-muted-foreground truncate">{conv.lastMessagePreview}</p>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1 shrink-0">
                  <p className="text-[10px] text-muted-foreground">
                    {new Date(conv.lastMessageAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                  </p>
                  {conv.unreadByAdmin > 0 && (
                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-bold flex items-center justify-center">
                      {conv.unreadByAdmin}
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

function SupportRequestsTab() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { data: requests, isLoading } = useListSupportRequests();
  const update = useUpdateSupportRequest();

  if (isLoading) return <p className="text-sm text-muted-foreground text-center py-8">{t("admin.loading")}</p>;
  if (!requests?.length) return <p className="text-sm text-muted-foreground text-center py-8">{t("admin.noSupport")}</p>;

  const setStatus = (r: SupportRequest, status: "new" | "resolved") =>
    update.mutate(
      { id: r.id, data: { status } },
      { onSuccess: () => queryClient.invalidateQueries() },
    );

  return (
    <div className="space-y-2">
      {requests.map((r) => (
        <div
          key={r.id}
          className={`rounded-xl border px-3 py-2 flex flex-col gap-2 ${r.status === "resolved" ? "bg-card border-border/50 opacity-70" : "bg-amber-500/5 border-amber-500/40"}`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold truncate">
                {r.firstName ?? ""}
                {r.username && <span className="text-muted-foreground font-normal ml-1">@{r.username}</span>}
                {!r.firstName && !r.username && <span className="text-muted-foreground font-normal">ID {r.telegramId ?? "?"}</span>}
              </p>
              <p className="text-[10px] text-muted-foreground">{new Date(r.createdAt).toLocaleString()}</p>
            </div>
            {r.status === "resolved" ? (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 shrink-0">
                <Check className="w-3 h-3" /> {t("admin.supportResolved")}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500 shrink-0">
                {t("admin.supportNew")}
              </span>
            )}
          </div>
          <p className="text-sm whitespace-pre-wrap break-words">{r.message}</p>
          <div className="flex justify-end">
            {r.status === "resolved" ? (
              <Button size="sm" variant="outline" className="text-xs" disabled={update.isPending}
                onClick={() => setStatus(r, "new")}>
                {t("admin.supportReopen")}
              </Button>
            ) : (
              <Button size="sm" className="text-xs" disabled={update.isPending}
                onClick={() => setStatus(r, "resolved")}>
                <Check className="w-3 h-3 mr-1" /> {t("admin.supportResolve")}
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function AdminAccountRow({ a }: { a: { id: number; username?: string | null; role: string; isActive: boolean; isMain: boolean; telegramId?: number | null; createdAt: string; lastLoginAt?: Date | string | null } }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const update = useUpdateAdminAccount();
  const remove = useDeleteAdminAccount();
  const [editingTgId, setEditingTgId] = useState(false);
  const [newTgId, setNewTgId] = useState("");

  return (
    <div className={`rounded-xl border px-3 py-2 flex flex-col gap-2 ${a.isActive ? "bg-card border-border/50" : "bg-destructive/5 border-destructive/30"}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-bold flex items-center gap-2 flex-wrap">
            {a.username ?? (a.telegramId ? `TG ${a.telegramId}` : `#${a.id}`)}
            {a.isMain && (
              <span className="text-[10px] font-mono uppercase tracking-wider text-primary border border-primary/40 rounded px-1">
                {t("admin.isMainBadge")}
              </span>
            )}
            {!a.isActive && (
              <span className="text-[10px] font-mono uppercase tracking-wider text-destructive border border-destructive/40 rounded px-1">
                {t("admin.disabled")}
              </span>
            )}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {a.role === "both" ? t("admin.roleBoth") : a.role === "location" ? t("admin.roleLocation") : t("admin.roleSales")} · {new Date(a.createdAt).toLocaleDateString()}
            {a.lastLoginAt && ` · Last login: ${new Date(a.lastLoginAt).toLocaleString()}`}
          </p>
          <div className="mt-1 max-w-[220px]">
            <Select
              value={a.role}
              onValueChange={(v) =>
                update.mutate({ id: a.id, data: { role: v as "sales" | "location" | "both" } }, { onSuccess: () => void queryClient.invalidateQueries() })
              }
            >
              <SelectTrigger className="h-7 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="sales">{t("admin.roleSales")}</SelectItem>
                <SelectItem value="location">{t("admin.roleLocation")}</SelectItem>
                <SelectItem value="both">{t("admin.roleBoth")}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <p className="text-[11px] text-muted-foreground flex items-center gap-1 flex-wrap">
            <span>TG:</span>
            {a.telegramId ? (
              <span className="font-mono">{a.telegramId}</span>
            ) : (
              <span className="text-zinc-400">—</span>
            )}
            <button
              type="button"
              className="text-primary text-[10px] underline"
              onClick={() => { setEditingTgId(!editingTgId); setNewTgId(String(a.telegramId ?? "")); }}
            >
              {t("admin.setTelegramId")}
            </button>
          </p>
          {editingTgId && (
            <div className="flex gap-1 mt-1">
              <Input
                value={newTgId}
                onChange={(e) => setNewTgId(e.target.value.replace(/\D/g, ""))}
                placeholder={t("admin.adminTelegramId")}
                inputMode="numeric"
                className="h-7 text-xs"
              />
              <Button
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={update.isPending}
                onClick={() => update.mutate(
                  { id: a.id, data: { telegramId: newTgId ? Number(newTgId) : null } },
                  { onSuccess: () => { setEditingTgId(false); void queryClient.invalidateQueries(); } }
                )}
              >✓</Button>
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setEditingTgId(false)}>✕</Button>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant={a.isActive ? "outline" : "default"}
            disabled={update.isPending}
            onClick={() => update.mutate({ id: a.id, data: { isActive: !a.isActive } }, { onSuccess: () => void queryClient.invalidateQueries() })}
          >
            <Power className="w-3 h-3 mr-1" />
            {a.isActive ? t("admin.disableAdmin") : t("admin.enableAdmin")}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={remove.isPending}
            onClick={() => remove.mutate({ id: a.id }, { onSuccess: () => void queryClient.invalidateQueries() })}
          >
            <Trash2 className="w-3 h-3" />
          </Button>
        </div>
      </div>
      <Button
        size="sm"
        variant={a.isMain ? "default" : "outline"}
        className="self-start text-xs h-7 rounded-lg"
        disabled={update.isPending}
        onClick={() => update.mutate({ id: a.id, data: { isMain: !a.isMain } }, { onSuccess: () => void queryClient.invalidateQueries() })}
      >
        <KeyRound className="w-3 h-3 mr-1" />
        {a.isMain ? t("admin.revokeMain") : t("admin.grantMain")}
      </Button>
    </div>
  );
}

function AdminsTab() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { data: admins, isLoading } = useListAdminAccounts();
  const create = useCreateAdminAccount();
  const remove = useDeleteAdminAccount();
  const update = useUpdateAdminAccount();
  const [role, setRole] = useState<"sales" | "location" | "both">("sales");
  const [telegramIdInput, setTelegramIdInput] = useState("");
  const [err, setErr] = useState("");

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    create.mutate(
      { data: { telegramId: Number(telegramIdInput), role } },
      {
        onSuccess: () => { setTelegramIdInput(""); queryClient.invalidateQueries(); },
        onError: () => setErr(t("admin.adminCreateError")),
      },
    );
  };

  const salesAdmins = admins?.filter((a) => a.role === "sales" || a.role === "both") ?? [];
  const locationAdmins = admins?.filter((a) => a.role === "location" || a.role === "both") ?? [];

  return (
    <div className="space-y-4">
      <form onSubmit={handleCreate} className="flex flex-col gap-2 p-3 rounded-xl bg-card border border-border/50">
        <p className="text-sm font-bold">{t("admin.addAdmin")}</p>
        <Input
          inputMode="numeric"
          placeholder={t("admin.adminTelegramId")}
          value={telegramIdInput}
          onChange={(e) => setTelegramIdInput(e.target.value.replace(/\D/g, ""))}
        />
        <div className="space-y-1">
          <Label className="text-xs font-semibold">{t("admin.role")}</Label>
          <Select value={role} onValueChange={(v) => setRole(v as "sales" | "location" | "both")}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="sales">{t("admin.roleSales")}</SelectItem>
              <SelectItem value="location">{t("admin.roleLocation")}</SelectItem>
              <SelectItem value="both">{t("admin.roleBoth")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <p className="text-[11px] text-muted-foreground">{t("admin.adminOtpHint")}</p>
        {err && <p className="text-xs text-destructive">{err}</p>}
        <Button type="submit" size="sm" disabled={create.isPending || !telegramIdInput}>
          <KeyRound className="w-3 h-3 mr-1" /> {t("admin.createAdmin")}
        </Button>
      </form>

      {isLoading ? (
        <p className="text-sm text-muted-foreground text-center py-4">{t("admin.loading")}</p>
      ) : (
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-sm font-bold text-muted-foreground">{t("admin.salesAdmins")}</p>
            {salesAdmins.length ? salesAdmins.map((a) => <AdminAccountRow key={a.id} a={a} />) : (
              <p className="text-xs text-muted-foreground">{t("placement.pendingEmpty")}</p>
            )}
          </div>
          <div className="space-y-2">
            <p className="text-sm font-bold text-muted-foreground">{t("admin.locationAdmins")}</p>
            {locationAdmins.length ? locationAdmins.map((a) => <AdminAccountRow key={a.id} a={a} />) : (
              <p className="text-xs text-muted-foreground">{t("placement.pendingEmpty")}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function DiscountsTab() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { data: discounts, isLoading } = useListDiscounts();
  const create = useCreateDiscount();
  const update = useUpdateDiscount();
  const remove = useDeleteDiscount();
  const [code, setCode] = useState("");
  const [percent, setPercent] = useState(10);
  const [maxUses, setMaxUses] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [err, setErr] = useState("");

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    create.mutate(
      {
        data: {
          code: code.trim().toUpperCase(),
          percent,
          maxUses: maxUses.trim() ? Number(maxUses) : null,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        },
      },
      {
        onSuccess: () => {
          setCode(""); setPercent(10); setMaxUses(""); setExpiresAt("");
          queryClient.invalidateQueries();
        },
        onError: () => setErr(t("admin.discountCreateError")),
      },
    );
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleCreate} className="flex flex-col gap-2 p-3 rounded-xl bg-card border border-border/50">
        <p className="text-sm font-bold">{t("admin.addDiscount")}</p>
        <Input
          placeholder={t("admin.discountCode")}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          className="uppercase font-mono tracking-wider"
        />
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-[11px] text-muted-foreground">{t("admin.discountPercent")}</label>
            <Input type="number" min={1} max={100} value={percent} onChange={(e) => setPercent(Number(e.target.value))} />
          </div>
          <div>
            <label className="text-[11px] text-muted-foreground">{t("admin.discountMaxUses")}</label>
            <Input type="number" min={1} value={maxUses} onChange={(e) => setMaxUses(e.target.value)} />
          </div>
        </div>
        <div>
          <label className="text-[11px] text-muted-foreground">{t("admin.discountExpires")}</label>
          <Input type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
        </div>
        {err && <p className="text-xs text-destructive">{err}</p>}
        <Button type="submit" size="sm" disabled={create.isPending || !code.trim() || percent < 1}>
          <Plus className="w-3 h-3 mr-1" /> {t("admin.createDiscount")}
        </Button>
      </form>

      {isLoading ? (
        <p className="text-sm text-muted-foreground text-center py-4">{t("admin.loading")}</p>
      ) : !discounts || discounts.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-4">{t("admin.noDiscounts")}</p>
      ) : (
        <div className="space-y-2">
          {discounts.map((d) => (
            <div key={d.id} className={`rounded-xl border px-3 py-2 flex items-center justify-between gap-2 ${d.isActive ? "bg-card border-border/50" : "bg-destructive/5 border-destructive/30"}`}>
              <div className="min-w-0">
                <p className="text-sm font-bold font-mono tracking-wider flex items-center gap-2">
                  {d.code}
                  <span className="text-primary">−{d.percent}%</span>
                  {!d.isActive && (
                    <span className="text-[10px] font-mono uppercase tracking-wider text-destructive border border-destructive/40 rounded px-1">
                      {t("admin.disabled")}
                    </span>
                  )}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {d.usedCount}
                  {d.maxUses != null ? `/${d.maxUses}` : ""} {t("admin.discountUsed")}
                  {d.expiresAt ? ` · ${new Date(d.expiresAt).toLocaleDateString()}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button size="sm" variant={d.isActive ? "outline" : "default"}
                  disabled={update.isPending}
                  onClick={() => update.mutate({ id: d.id, data: { isActive: !d.isActive } }, { onSuccess: () => queryClient.invalidateQueries() })}>
                  <Power className="w-3 h-3 mr-1" />
                  {d.isActive ? t("admin.disable") : t("admin.enable")}
                </Button>
                <Button size="sm" variant="destructive"
                  disabled={remove.isPending}
                  onClick={() => remove.mutate({ id: d.id }, { onSuccess: () => queryClient.invalidateQueries() })}>
                  <Trash2 className="w-3 h-3" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function StatCard({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl bg-card border border-border/50 p-3 flex flex-col gap-1">
      <div className="text-primary">{icon}</div>
      <span className="text-xl font-mono font-black">{value}</span>
      <span className="text-[11px] text-muted-foreground uppercase tracking-wide">{label}</span>
    </div>
  );
}

function WalletTab() {
  const { t } = useI18n();
  const { data: summary } = useGetWalletSummary();
  return (
    <div className="flex flex-col gap-4">
      <div className="p-4 rounded-xl bg-card border border-border/50">
        <p className="text-sm font-bold mb-3">{t("admin.walletSummary")}</p>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">{t("admin.walletTotal")}</span>
            <span className="font-mono font-black">
              ${summary ? summary.totalBalanceUsd.toFixed(2) : "…"}
            </span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">{t("admin.walletUsersWithBalance")}</span>
            <span className="font-mono font-bold">{summary ? summary.usersWithBalance : "…"}</span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">{t("admin.walletPendingWd")}</span>
            <span className="font-mono font-bold">
              ${summary ? summary.pendingWithdrawalsUsd.toFixed(2) : "…"}
              {summary && summary.pendingWithdrawalsCount > 0 ? ` (${summary.pendingWithdrawalsCount})` : ""}
            </span>
          </div>
        </div>
      </div>
      <WalletAddressForm network="ton" />
      <WalletAddressForm network="tron" />
    </div>
  );
}

function WalletAddressForm({ network }: { network: "ton" | "tron" }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const isTron = network === "tron";
  const tonQuery = useGetTonAddress();
  const tronQuery = useGetTronAddress();
  const { data, isLoading } = isTron ? tronQuery : tonQuery;
  const saveTon = useSetTonAddress();
  const saveTron = useSetTronAddress();
  const save = isTron ? saveTron : saveTon;
  const [address, setAddress] = useState("");
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    if (data && !dirty) setAddress(data.address ?? "");
  }, [data, dirty]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    setErr("");
    save.mutate(
      { data: { address: address.trim() } },
      {
        onSuccess: () => {
          setDirty(false);
          setMsg(t("admin.walletSaved"));
          queryClient.invalidateQueries();
        },
        onError: () => setErr(t(isTron ? "admin.walletInvalidTron" : "admin.walletInvalid")),
      },
    );
  };

  return (
    <form onSubmit={handleSave} className="flex flex-col gap-3 p-4 rounded-xl bg-card border border-border/50">
      <div className="flex items-center gap-2">
        <Wallet className="w-4 h-4 text-primary" />
        <p className="text-sm font-bold">
          {t(isTron ? "admin.walletAddressTron" : "admin.walletAddress")}
        </p>
      </div>
      <Input
        placeholder={isTron ? "T…" : "UQ… / EQ…"}
        value={isLoading ? "" : address}
        onChange={(e) => {
          setAddress(e.target.value);
          setDirty(true);
          setMsg("");
          setErr("");
        }}
        className="font-mono text-xs"
      />
      {!isLoading && !data?.address && !dirty && (
        <p className="text-[11px] text-muted-foreground">{t("admin.walletEmpty")}</p>
      )}
      <p className="text-[11px] text-muted-foreground leading-relaxed">{t("admin.walletHint")}</p>
      {msg && <p className="text-xs text-primary">{msg}</p>}
      {err && <p className="text-xs text-destructive">{err}</p>}
      <Button type="submit" size="sm" disabled={save.isPending || !address.trim() || !dirty}>
        {t("admin.save")}
      </Button>
    </form>
  );
}

function FeaturesTab() {
  const { t } = useI18n();
  const { data: features, isLoading } = useListFeatures();
  const toggle = useSetFeature();
  const { data: quotaData } = useGetNewcomerQuota();
  const setQuota = useSetNewcomerQuota();
  const { data: maxOpenData } = useGetMaxOpenOrders();
  const setMaxOpen = useSetMaxOpenOrders();
  const { toast } = useToast();
  const [quotaInput, setQuotaInput] = React.useState<string>("");
  const [maxOpenInput, setMaxOpenInput] = React.useState<string>("");
  const [authMode, setAuthModeState] = React.useState<"telegram_only" | "email_only" | "both" | null>(null);
  const [savingAuthMode, setSavingAuthMode] = React.useState(false);

  React.useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}api/settings/auth-mode`.replace(/\/+/g, "/").replace(":/", "://"), { credentials: "include" })
      .then((r) => r.json())
      .then((d) => { if (d.authMode) setAuthModeState(d.authMode as "telegram_only" | "email_only" | "both"); })
      .catch(() => {});
  }, []);

  const handleAuthModeChange = async (mode: "telegram_only" | "email_only" | "both") => {
    setSavingAuthMode(true);
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}api/settings/auth-mode`.replace(/\/+/g, "/").replace(":/", "://"), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ authMode: mode }),
      });
      if (r.ok) {
        setAuthModeState(mode);
        toast({ title: "Auth mode saved" });
      } else {
        toast({ title: "Failed to save auth mode", variant: "destructive" });
      }
    } catch {
      toast({ title: "Failed to save auth mode", variant: "destructive" });
    } finally {
      setSavingAuthMode(false);
    }
  };

  React.useEffect(() => {
    if (quotaData !== undefined) setQuotaInput(String(quotaData.quota));
  }, [quotaData]);

  React.useEffect(() => {
    if (maxOpenData !== undefined) setMaxOpenInput(String(maxOpenData.limit));
  }, [maxOpenData]);

  const newcomerEnabled = (features ?? []).some(
    (f) => f.key === "newcomer_free_drop" && f.enabled,
  );

  const groups = ["catalog", "payments", "social", "admin", "security"] as const;

  const handleToggle = (key: string, enabled: boolean) => {
    toggle.mutate(
      { key, data: { enabled } },
      {
        onSuccess: () => toast({ title: t("admin.featureSaved") }),
        onError: () => toast({ title: t("admin.featureError"), variant: "destructive" }),
      },
    );
  };

  const handleSaveQuota = () => {
    const n = parseInt(quotaInput, 10);
    if (isNaN(n) || n < 0) return;
    setQuota.mutate(
      { data: { quota: n } },
      {
        onSuccess: () => toast({ title: t("admin.newcomerQuotaSaved") }),
        onError: () => toast({ title: t("admin.newcomerQuotaError"), variant: "destructive" }),
      },
    );
  };

  const handleSaveMaxOpen = () => {
    const n = parseInt(maxOpenInput, 10);
    if (isNaN(n) || n < 1) return;
    setMaxOpen.mutate(
      { data: { limit: n } },
      {
        onSuccess: () => toast({ title: t("admin.maxOpenOrdersSaved") }),
        onError: () => toast({ title: t("admin.maxOpenOrdersError"), variant: "destructive" }),
      },
    );
  };

  if (isLoading) return <p className="text-sm text-muted-foreground">{t("admin.loading")}</p>;

  return (
    <div className="space-y-5">
      <p className="text-sm font-bold">{t("admin.features")}</p>
      {groups.map((group) => {
        const groupFeatures = (features ?? []).filter((f) => f.group === group);
        if (!groupFeatures.length) return null;
        return (
          <div key={group} className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{group}</p>
            <div className="space-y-2">
              {groupFeatures.map((f) => (
                <div key={f.key} className="flex items-start justify-between gap-3 rounded-lg border p-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{f.label}</p>
                    <p className="text-xs text-muted-foreground leading-snug">{f.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggle(f.key, !f.enabled)}
                    disabled={toggle.isPending}
                    className="shrink-0 mt-0.5"
                    aria-label={f.enabled ? "Disable" : "Enable"}
                  >
                    {f.enabled ? (
                      <ToggleRight className="w-7 h-7 text-primary" />
                    ) : (
                      <ToggleLeft className="w-7 h-7 text-muted-foreground" />
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        );
      })}
      {newcomerEnabled && (
        <div className="rounded-lg border p-4 space-y-3">
          <div>
            <p className="text-sm font-medium">{t("admin.newcomerQuota")}</p>
            <p className="text-xs text-muted-foreground leading-snug">{t("admin.newcomerQuotaHint")}</p>
          </div>
          <div className="flex gap-2">
            <Input
              type="number"
              min={0}
              value={quotaInput}
              onChange={(e) => setQuotaInput(e.target.value)}
              className="w-32"
            />
            <Button size="sm" onClick={handleSaveQuota} disabled={setQuota.isPending}>
              {t("admin.save")}
            </Button>
          </div>
        </div>
      )}

      {/* Max open orders per buyer */}
      <div className="rounded-lg border p-4 space-y-3">
        <div>
          <p className="text-sm font-medium">{t("admin.maxOpenOrders")}</p>
          <p className="text-xs text-muted-foreground leading-snug">{t("admin.maxOpenOrdersHint")}</p>
        </div>
        <div className="flex gap-2">
          <Input
            type="number"
            min={1}
            value={maxOpenInput}
            onChange={(e) => setMaxOpenInput(e.target.value)}
            className="w-32"
          />
          <Button size="sm" onClick={handleSaveMaxOpen} disabled={setMaxOpen.isPending}>
            {t("admin.save")}
          </Button>
        </div>
      </div>

      {/* Auth mode selector */}
      {authMode !== null && (
        <div className="rounded-lg border p-4 space-y-3">
          <div>
            <p className="text-sm font-medium">Login method</p>
            <p className="text-xs text-muted-foreground leading-snug">Choose which auth methods users can use to sign in.</p>
          </div>
          <div className="flex flex-col gap-2">
            {(["telegram_only", "email_only", "both"] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                disabled={savingAuthMode}
                onClick={() => { if (authMode !== mode) void handleAuthModeChange(mode); }}
                className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  authMode === mode
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-transparent text-foreground hover:bg-muted/50"
                }`}
              >
                <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${authMode === mode ? "border-primary" : "border-muted-foreground"}`}>
                  {authMode === mode && <div className="w-2 h-2 rounded-full bg-primary" />}
                </div>
                <div>
                  <p className="text-sm font-medium">
                    {mode === "telegram_only" ? "Telegram only" : mode === "email_only" ? "Email only" : "Both (Telegram + Email)"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {mode === "telegram_only"
                      ? "Standard Mini App login. Email auth is disabled."
                      : mode === "email_only"
                      ? "Email + password login only. Telegram auth is blocked."
                      : "Users can sign in with either Telegram or email."}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function DeliveryTab() {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: requests, isLoading } = useListDeliveryRequests();
  const updateRequest = useUpdateDeliveryRequest();

  const statusLabel = (status: string) => {
    if (status === "pending") return t("admin.deliveryStatusPending");
    if (status === "ready") return t("admin.deliveryStatusReady");
    if (status === "paid") return t("admin.deliveryStatusPaid");
    if (status === "delivered") return t("admin.deliveryStatusDelivered");
    return status;
  };

  const statusColor = (status: string) => {
    if (status === "pending") return "text-yellow-500";
    if (status === "ready") return "text-primary";
    if (status === "paid") return "text-green-500";
    if (status === "delivered") return "text-muted-foreground";
    return "";
  };

  const handleUpdate = async (id: number, newStatus: "ready" | "delivered") => {
    try {
      await updateRequest.mutateAsync({ id, data: { status: newStatus } });
      queryClient.invalidateQueries({ queryKey: ["listDeliveryRequests"] });
    } catch {
      toast({ title: t("admin.deliveryError"), variant: "destructive" });
    }
  };

  if (isLoading) return <p className="text-sm text-muted-foreground text-center py-8">…</p>;
  if (!requests?.length) return <p className="text-sm text-muted-foreground text-center py-8">{t("admin.deliveryEmpty")}</p>;

  return (
    <div className="space-y-3">
      {requests.map((req) => (
        <div key={req.id} className="rounded-xl bg-card border border-border/50 p-4 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2">
                <p className="text-xs text-muted-foreground font-mono">#{req.id}</p>
                <p className="text-xs text-muted-foreground">
                  {req.userFirstName ?? req.userUsername ?? `uid:${req.userId}`}
                  {req.userUsername ? ` @${req.userUsername}` : ""}
                </p>
                <p className="text-xs text-muted-foreground ml-auto shrink-0">
                  {new Date(req.createdAt).toLocaleDateString()}
                </p>
              </div>
              <p className="font-bold text-sm truncate">{req.productTitle ?? `Product #${req.productId}`}</p>
              <p className="text-xs text-muted-foreground truncate">{req.addressText}</p>
            </div>
            <span className={`text-xs font-bold shrink-0 ${statusColor(req.status)}`}>
              {statusLabel(req.status)}
            </span>
          </div>
          <div className="flex gap-2 pt-1">
            {req.status === "pending" && (
              <Button
                size="sm"
                className="h-8 text-xs"
                onClick={() => handleUpdate(req.id, "ready")}
                disabled={updateRequest.isPending}
              >
                {t("admin.deliveryMarkReady")}
              </Button>
            )}
            {req.status === "paid" && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 text-xs"
                onClick={() => handleUpdate(req.id, "delivered")}
                disabled={updateRequest.isPending}
              >
                {t("admin.deliveryMarkDelivered")}
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function BroadcastTab() {
  const { t } = useI18n();
  const [message, setMessage] = useState("");
  const [targetId, setTargetId] = useState("");
  const [result, setResult] = useState<{ sent: number; failed: number; total: number } | null>(null);
  const send = useSendBroadcast();
  const { toast } = useToast();

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    setResult(null);
    send.mutate(
      {
        data: {
          message: message.trim(),
          targetTelegramId: targetId.trim() ? Number(targetId.trim()) : undefined,
        },
      },
      {
        onSuccess: (data) => {
          setResult(data);
          setMessage("");
          setTargetId("");
          toast({ title: t("admin.broadcastSent") });
        },
        onError: () => toast({ title: t("admin.broadcastError"), variant: "destructive" }),
      },
    );
  };

  return (
    <form onSubmit={handleSend} className="space-y-4">
      <p className="text-sm font-bold">{t("admin.broadcast")}</p>
      <Field label={t("admin.broadcastMessage")} hint={t("admin.broadcastMessageHint")}>
        <textarea
          className="flex min-h-[100px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring resize-none"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={t("admin.broadcastPlaceholder")}
        />
      </Field>
      <Field label={t("admin.broadcastTarget")} hint={t("admin.broadcastTargetHint")}>
        <Input
          type="number"
          value={targetId}
          onChange={(e) => setTargetId(e.target.value)}
          placeholder={t("admin.broadcastTargetPlaceholder")}
        />
      </Field>
      {result && (
        <div className="rounded-lg border p-3 text-sm space-y-1">
          <p><span className="font-medium text-primary">✓ {result.sent}</span> {t("admin.broadcastSentCount")}</p>
          {result.failed > 0 && <p><span className="font-medium text-destructive">✗ {result.failed}</span> {t("admin.broadcastFailedCount")}</p>}
          <p className="text-xs text-muted-foreground">{t("admin.broadcastTotal")}: {result.total}</p>
        </div>
      )}
      <Button type="submit" size="sm" disabled={send.isPending || !message.trim()}>
        <Megaphone className="w-4 h-4 mr-1" /> {t("admin.broadcastSend")}
      </Button>
    </form>
  );
}

function ReferralTab() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { data, isLoading } = useGetReferralSettings();
  const save = useSetReferralSettings();
  const [percent, setPercent] = useState("");
  const [dirty, setDirty] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    if (data && !dirty) {
      setPercent(String(data.rewardPercent));
    }
  }, [data, dirty]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    setErr("");
    const rewardPercent = Number(percent);
    if (!Number.isFinite(rewardPercent) || rewardPercent < 0 || rewardPercent > 50) {
      setErr(t("admin.referralInvalid"));
      return;
    }
    save.mutate(
      { data: { rewardPercent } },
      {
        onSuccess: () => {
          setDirty(false);
          setMsg(t("admin.referralSaved"));
          queryClient.invalidateQueries();
        },
        onError: () => setErr(t("admin.referralInvalid")),
      },
    );
  };

  return (
    <form onSubmit={handleSave} className="flex flex-col gap-3 p-4 rounded-xl bg-card border border-border/50">
      <div className="flex items-center gap-2">
        <Gift className="w-4 h-4 text-primary" />
        <p className="text-sm font-bold">{t("admin.referral")}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label className="text-[11px] uppercase tracking-widest text-muted-foreground">
          {t("admin.referralPercent")}
        </label>
        <Input
          type="number"
          min={0}
          max={50}
          step="1"
          value={isLoading ? "" : percent}
          onChange={(e) => {
            setPercent(e.target.value);
            setDirty(true);
            setMsg("");
            setErr("");
          }}
        />
      </div>
      <p className="text-[11px] text-muted-foreground leading-relaxed">{t("admin.referralHint")}</p>
      {msg && <p className="text-xs text-primary">{msg}</p>}
      {err && <p className="text-xs text-destructive">{err}</p>}
      <Button type="submit" size="sm" disabled={save.isPending || !dirty}>
        {t("admin.save")}
      </Button>
    </form>
  );
}

function WithdrawalsTab() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { data, isLoading } = useListWithdrawals();
  const update = useUpdateWithdrawal();
  const { toast } = useToast();
  const [txHashById, setTxHashById] = useState<Record<number, string>>({});
  const [noteById, setNoteById] = useState<Record<number, string>>({});

  const decide = (id: number, status: "paid" | "rejected") => {
    update.mutate(
      {
        id,
        data: {
          status,
          txHash: status === "paid" ? txHashById[id]?.trim() || undefined : undefined,
          note: noteById[id]?.trim() || undefined,
        },
      },
      {
        onSuccess: () => {
          toast({ title: t("admin.save") });
          queryClient.invalidateQueries({ queryKey: getListWithdrawalsQueryKey() });
        },
        onError: () => toast({ title: t("admin.withdrawalError"), variant: "destructive" }),
      },
    );
  };

  if (isLoading) {
    return <p className="text-sm text-muted-foreground p-4">…</p>;
  }
  if (!data || data.length === 0) {
    return <p className="text-sm text-muted-foreground p-4">{t("admin.withdrawalsEmpty")}</p>;
  }

  const statusLabel = (s: string) =>
    s === "paid"
      ? t("admin.withdrawalPaid")
      : s === "rejected"
        ? t("admin.withdrawalRejected")
        : t("admin.withdrawalPending");

  return (
    <div className="flex flex-col gap-3">
      {data.map((w) => (
        <div key={w.id} className="flex flex-col gap-2 p-4 rounded-xl bg-card border border-border/50">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ArrowUpFromLine className="w-4 h-4 text-primary" />
              <span className="text-sm font-black">${w.amountUsd.toFixed(2)}</span>
              <span className="text-[10px] uppercase tracking-widest px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                {w.network}
              </span>
            </div>
            <span
              className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded-full ${
                w.status === "pending"
                  ? "bg-amber-500/15 text-amber-500"
                  : w.status === "paid"
                    ? "bg-emerald-500/15 text-emerald-500"
                    : "bg-destructive/15 text-destructive"
              }`}
            >
              {statusLabel(w.status)}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground">
            {w.username ? `@${w.username}` : `#${w.userTelegramId}`} · {new Date(w.createdAt).toLocaleString()}
          </p>
          <p className="text-xs font-mono break-all bg-muted/40 rounded px-2 py-1">{w.address}</p>
          {w.txHash && (
            <p className="text-[11px] text-muted-foreground break-all">tx: {w.txHash}</p>
          )}
          {w.note && <p className="text-[11px] text-muted-foreground">{w.note}</p>}
          {w.status === "pending" && (
            <div className="flex flex-col gap-2 mt-1">
              <Input
                placeholder={t("admin.withdrawalTxHash")}
                value={txHashById[w.id] ?? ""}
                onChange={(e) => setTxHashById((s) => ({ ...s, [w.id]: e.target.value }))}
              />
              <Input
                placeholder={t("admin.withdrawalNote")}
                value={noteById[w.id] ?? ""}
                onChange={(e) => setNoteById((s) => ({ ...s, [w.id]: e.target.value }))}
              />
              <div className="flex gap-2">
                <Button
                  size="sm"
                  className="flex-1"
                  disabled={update.isPending || !(txHashById[w.id]?.trim())}
                  onClick={() => decide(w.id, "paid")}
                >
                  {t("admin.withdrawalMarkPaid")}
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  className="flex-1"
                  disabled={update.isPending}
                  onClick={() => decide(w.id, "rejected")}
                >
                  {t("admin.withdrawalReject")}
                </Button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function OtpLoginSection({
  queryClient,
  initData,
}: {
  queryClient: ReturnType<typeof useQueryClient>;
  initData: string;
}) {
  const { t } = useI18n();
  const [step, setStep] = useState<"idle" | "sent">("idle");
  const [otp, setOtp] = useState("");
  const [shownCode, setShownCode] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<"" | "cooldown" | "locked" | "wrong" | "authExpired">("");
  const requestOtpMut = useRequestAdminOtp();
  const generateOtpMut = useGenerateAdminOtp();
  const verifyOtpMut = useVerifyAdminOtp();

  const handleShowHere = () => {
    setOtpError("");
    generateOtpMut.mutate(
      { data: { initData } },
      {
        onSuccess: (result) => {
          setShownCode(result.password);
          setStep("sent");
          setOtp("");
        },
        onError: (err) => {
          const status = (err as { status?: number } | null)?.status;
          setOtpError(status === 429 ? "cooldown" : status === 401 ? "authExpired" : "wrong");
        },
      },
    );
  };

  const handleRequest = () => {
    setOtpError("");
    requestOtpMut.mutate(
      { data: { initData } },
      {
        onSuccess: () => { setStep("sent"); setOtp(""); setShownCode(null); },
        onError: (err) => {
          const status = (err as { status?: number } | null)?.status;
          setOtpError(status === 429 ? "cooldown" : status === 401 ? "authExpired" : "wrong");
        },
      },
    );
  };

  const handleVerify = () => {
    setOtpError("");
    verifyOtpMut.mutate(
      { data: { initData, otp } },
      {
        onSuccess: (result) => {
          if (result.authenticated) {
            void queryClient.invalidateQueries();
          } else if (result.locked) {
            setOtpError("locked");
          } else {
            setOtpError("wrong");
          }
        },
        onError: (err) => {
          const status = (err as { status?: number } | null)?.status;
          setOtpError(status === 403 ? "locked" : "wrong");
        },
      },
    );
  };

  return (
    <div className="w-full max-w-xs flex flex-col gap-3">
      <p className="text-xs text-muted-foreground text-center">{t("admin.otpChooseHint")}</p>
      {step === "idle" && (
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="flex items-center justify-center gap-2 w-full rounded-xl bg-primary text-primary-foreground px-4 py-2.5 text-sm font-medium disabled:opacity-50"
            onClick={handleShowHere}
            disabled={generateOtpMut.isPending || requestOtpMut.isPending}
          >
            <KeyRound className="w-4 h-4" />
            {generateOtpMut.isPending ? t("admin.otpSending") : t("admin.otpShowHere")}
          </button>
          <button
            type="button"
            className="flex items-center justify-center gap-2 w-full rounded-xl border border-border px-4 py-2.5 text-sm font-medium bg-card hover:bg-muted transition-colors disabled:opacity-50"
            onClick={handleRequest}
            disabled={requestOtpMut.isPending || generateOtpMut.isPending}
          >
            {requestOtpMut.isPending ? t("admin.otpSending") : t("admin.otpButton")}
          </button>
        </div>
      )}
      {step === "sent" && (
        <div className="flex flex-col gap-2">
          {shownCode ? (
            <div className="flex flex-col gap-1 items-center">
              <p className="text-xs text-muted-foreground">{t("admin.otpYourCode")}</p>
              <p className="font-mono text-2xl font-bold tracking-[0.3em] select-all">{shownCode}</p>
            </div>
          ) : (
            <p className="text-xs text-green-600 text-center font-medium">✓ {t("admin.otpSent")}</p>
          )}
          <Input
            type="text"
            inputMode="numeric"
            maxLength={6}
            placeholder={t("admin.otpInput")}
            value={otp}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
            autoComplete="one-time-code"
          />
          <button
            type="button"
            className="flex items-center justify-center gap-2 w-full rounded-xl bg-primary text-primary-foreground px-4 py-2.5 text-sm font-medium disabled:opacity-50"
            onClick={handleVerify}
            disabled={verifyOtpMut.isPending || otp.length !== 6}
          >
            {verifyOtpMut.isPending ? t("admin.otpVerifying") : t("admin.otpVerify")}
          </button>
          <button
            type="button"
            className="text-xs text-muted-foreground underline text-center"
            onClick={() => { setStep("idle"); setOtp(""); setShownCode(null); setOtpError(""); requestOtpMut.reset(); generateOtpMut.reset(); }}
          >
            {t("admin.otpResend")}
          </button>
        </div>
      )}
      {otpError && (
        <p className="text-xs text-destructive text-center">
          {otpError === "cooldown" ? t("admin.otpCooldown")
            : otpError === "locked" ? t("admin.otpLocked")
            : otpError === "authExpired" ? t("admin.otpAuthExpired")
            : t("admin.otpError")}
        </p>
      )}
    </div>
  );
}

function AdminLogin() {
  const { t } = useI18n();
  const [, setLocation] = useLocation();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [captchaAnswer, setCaptchaAnswer] = useState("");
  const [error, setError] = useState<"none" | "invalid" | "locked" | "captcha">("none");
  const [showLegacy, setShowLegacy] = useState(false);
  const [eligible, setEligible] = useState<boolean | null>(null);
  const queryClient = useQueryClient();
  const login = useAdminLogin();
  const captcha = useGetAdminCaptcha();
  const checkEligibleMut = useCheckAdminOtpEligible();
  const generateOwnerMut = useGenerateOwnerPassword();
  const { user: tgUser, isLoading: authLoading } = useTelegramAuthContext();
  const isOwner = !!tgUser?.isOwner;

  const initData =
    typeof window !== "undefined"
      ? ((window as Window & { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp?.initData ?? "")
      : "";

  useEffect(() => {
    // Wait for Telegram auth to resolve — deciding on a half-initialized
    // session would lock an eligible sub-admin into the wrong branch.
    if (authLoading) return;
    if (isOwner || !initData) { setEligible(false); return; }
    checkEligibleMut.mutate(
      { data: { initData } },
      {
        onSuccess: (result) => setEligible(result.eligible),
        onError: () => setEligible(false),
      },
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwner, initData, authLoading]);

  const handleOwnerGetPassword = () => {
    setError("none");
    generateOwnerMut.mutate(undefined, {
      onSuccess: (data) => setPassword(data.password),
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError("none");
    const token = captcha.data?.token;
    if (!token) {
      setError("captcha");
      captcha.refetch();
      return;
    }
    const base = {
      password: password.trim(),
      captchaToken: token,
      captchaAnswer: captchaAnswer.trim(),
    };
    const payload = username.trim() ? { ...base, username: username.trim() } : base;
    login.mutate(
      { data: payload },
      {
        onSuccess: (result) => {
          if (result.authenticated) {
            queryClient.invalidateQueries();
          } else {
            setError(result.locked ? "locked" : "invalid");
            setCaptchaAnswer("");
            captcha.refetch();
          }
        },
        onError: (err) => {
          const data =
            (err as { data?: { locked?: boolean; code?: string } | null } | null)?.data ?? null;
          setError(data?.code === "captcha" ? "captcha" : data?.locked ? "locked" : "invalid");
          setCaptchaAnswer("");
          captcha.refetch();
        },
      },
    );
  };

  return (
    <div
      className="flex-1 flex flex-col items-center justify-center px-6 pb-10"
      style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 4rem)" }}
    >
      <button
        onClick={() => setLocation("/catalog")}
        className="w-9 h-9 flex items-center justify-center rounded-full bg-card border border-border text-foreground hover:text-primary transition-colors absolute left-4"
        style={{ top: "calc(env(safe-area-inset-top, 0px) + 4.5rem)" }}
        aria-label="Back"
      >
        <ArrowLeft className="w-4 h-4" />
      </button>
      <div className="w-full max-w-xs flex flex-col gap-4">
        <div className="text-center mb-2">
          <h1 className="text-2xl font-display font-black text-primary mb-1">{t("admin.loginTitle")}</h1>
          <p className="text-xs text-muted-foreground">
            {isOwner
              ? t("admin.loginOwnerHint")
              : eligible
                ? t("admin.loginOtpHint")
                : showLegacy
                  ? t("admin.loginLegacyHint")
                  : ""}
          </p>
        </div>

        {/* Still checking whether this Telegram account is a registered admin. */}
        {!isOwner && (authLoading || (initData !== "" && eligible === null)) && (
          <p className="text-sm text-muted-foreground text-center py-6">{t("admin.loginChecking")}</p>
        )}

        {/* Registered Telegram admin — one-time code flow only, no passwords. */}
        {!isOwner && eligible === true && (
          <OtpLoginSection queryClient={queryClient} initData={initData} />
        )}

        {/* Owner or legacy username+password account. */}
        {(isOwner || eligible === false) && (isOwner || showLegacy) && (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            {isOwner ? (
              <button
                type="button"
                className="flex items-center justify-center gap-2 w-full rounded-xl border border-primary/40 text-primary px-4 py-2.5 text-sm font-medium bg-card hover:bg-muted transition-colors disabled:opacity-50"
                onClick={handleOwnerGetPassword}
                disabled={generateOwnerMut.isPending}
              >
                <KeyRound className="w-4 h-4" />
                {generateOwnerMut.isPending ? t("admin.otpSending") : t("admin.ownerGetPassword")}
              </button>
            ) : (
              <Input
                type="text"
                placeholder={t("admin.loginUsername")}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
              />
            )}
            {isOwner && generateOwnerMut.isError && (
              <p className="text-xs text-destructive text-center">{t("admin.ownerGetPasswordError")}</p>
            )}
            <Input
              type={isOwner ? "text" : "password"}
              placeholder={t("admin.password")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoFocus={!username && !isOwner}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoComplete="off"
            />
            <div className="flex flex-col gap-2">
              <p className="text-[11px] text-muted-foreground">{t("admin.captchaHint")}</p>
              <div className="flex items-center gap-2">
                <div
                  className="flex-1 h-14 rounded-lg bg-white flex items-center justify-center overflow-hidden [&>svg]:h-full [&>svg]:w-full"
                  dangerouslySetInnerHTML={{ __html: captcha.data?.svg ?? "" }}
                />
                <button
                  type="button"
                  onClick={() => {
                    setCaptchaAnswer("");
                    captcha.refetch();
                  }}
                  className="w-11 h-11 shrink-0 flex items-center justify-center rounded-lg bg-card border border-border text-muted-foreground hover:text-primary transition-colors"
                  aria-label={t("admin.captchaRefresh")}
                >
                  <RefreshCw className={`w-4 h-4 ${captcha.isFetching ? "animate-spin" : ""}`} />
                </button>
              </div>
              <Input
                type="text"
                placeholder={t("admin.captchaPlaceholder")}
                value={captchaAnswer}
                onChange={(e) => setCaptchaAnswer(e.target.value)}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="off"
              />
            </div>
            {error !== "none" && (
              <p className="text-sm text-destructive text-center">
                {error === "locked"
                  ? t("admin.loginLocked")
                  : error === "captcha"
                    ? t("admin.captchaError")
                    : t("admin.loginError")}
              </p>
            )}
            <Button type="submit" disabled={login.isPending || !password || !captchaAnswer}>
              {t("admin.login")}
            </Button>
          </form>
        )}

        {/* Legacy accounts toggle — hidden by default for everyone else. */}
        {!isOwner && eligible === false && !showLegacy && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground text-center">{t("admin.loginNotAdmin")}</p>
            <button
              type="button"
              className="text-xs text-muted-foreground underline text-center"
              onClick={() => setShowLegacy(true)}
            >
              {t("admin.loginLegacyToggle")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Branding / Constructor tab
// ---------------------------------------------------------------------------

function BrandingTab() {
  const { t } = useI18n();
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: branding, isLoading } = useGetShopSettings();
  const update = useUpdateShopSettings();
  const requestUpload = useRequestUploadUrl();
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [logoUploading, setLogoUploading] = useState(false);

  const [form, setForm] = useState({
    shopName: "PikaDrop",
    logoUrl: "",
    primaryHex: "#f5a000",
    bgFrom: "#0a0a0a",
    bgTo: "#1a1000",
    bgAngle: 135,
  });

  useEffect(() => {
    if (branding) {
      setForm({
        shopName: branding.shopName,
        logoUrl: branding.logoUrl,
        primaryHex: branding.primaryHex,
        bgFrom: branding.bgFrom,
        bgTo: branding.bgTo,
        bgAngle: branding.bgAngle,
      });
    }
  }, [branding]);

  const setField = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) =>
    setForm((f) => ({ ...f, [k]: v }));

  const hexInput = (k: "primaryHex" | "bgFrom" | "bgTo") => (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    if (/^#[0-9a-fA-F]{0,6}$/.test(v)) setField(k, v as string);
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/svg+xml", "image/gif"].includes(file.type)) {
      toast({ title: "Only image files allowed (JPG, PNG, WEBP, SVG, GIF)", variant: "destructive" });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast({ title: "Image must be under 5 MB", variant: "destructive" });
      return;
    }
    setLogoUploading(true);
    try {
      const result = await new Promise<{ uploadURL: string; objectPath: string }>((resolve, reject) => {
        requestUpload.mutate(
          { data: { name: file.name, size: file.size, contentType: file.type, prefix: "logos/" } },
          { onSuccess: (d) => resolve(d as { uploadURL: string; objectPath: string }), onError: reject },
        );
      });
      const uploadRes = await fetch(result.uploadURL, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      if (!uploadRes.ok) throw new Error("Upload failed");
      setField("logoUrl", result.objectPath);
      toast({ title: "Logo uploaded" });
    } catch {
      toast({ title: t("admin.brandError"), variant: "destructive" });
    } finally {
      setLogoUploading(false);
    }
  };

  const handleSave = () => {
    update.mutate(
      { data: { ...form, bgAngle: Number(form.bgAngle) } },
      {
        onSuccess: (saved) => {
          applyBranding(saved);
          qc.invalidateQueries({ queryKey: getGetShopSettingsQueryKey() });
          toast({ title: t("admin.brandSaved") });
        },
        onError: () => toast({ title: t("admin.brandError"), variant: "destructive" }),
      },
    );
  };

  if (isLoading) return <p className="text-sm text-muted-foreground">{t("admin.loading")}</p>;

  return (
    <div className="space-y-5">
      <p className="text-sm font-bold">{t("admin.branding")}</p>

      <Field label={t("admin.brandShopName")}>
        <Input value={form.shopName} onChange={(e) => setField("shopName", e.target.value)} maxLength={64} />
      </Field>

      <Field label={t("admin.brandLogoUrl")} hint={t("admin.brandLogoHint")}>
        <div className="flex gap-2">
          <Input value={form.logoUrl} onChange={(e) => setField("logoUrl", e.target.value)} placeholder="https://..." className="flex-1" />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={logoUploading}
            onClick={() => logoInputRef.current?.click()}
            className="shrink-0 flex items-center gap-1.5"
          >
            <Image className="w-4 h-4" />
            {logoUploading ? t("product.uploading") : "Upload"}
          </Button>
        </div>
        <input
          ref={logoInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/svg+xml,image/gif"
          className="hidden"
          onChange={handleLogoUpload}
        />
        {form.logoUrl && (
          <img src={storageUrl(form.logoUrl)} alt="logo preview" className="mt-2 h-10 max-w-[120px] object-contain rounded" />
        )}
      </Field>

      <Field label={t("admin.brandPrimaryHex")}>
        <div className="flex gap-2 items-center">
          <input
            type="color"
            value={form.primaryHex}
            onChange={(e) => setField("primaryHex", e.target.value)}
            className="w-10 h-10 cursor-pointer rounded border border-border bg-transparent"
          />
          <Input value={form.primaryHex} onChange={hexInput("primaryHex")} className="font-mono uppercase" maxLength={7} />
        </div>
      </Field>

      <div className="space-y-3">
        <p className="text-xs font-semibold">{t("admin.brandBackground")}</p>
        <div className="flex gap-3">
          <div className="flex-1 space-y-1">
            <p className="text-[11px] text-muted-foreground">{t("admin.brandBgFrom")}</p>
            <div className="flex gap-2 items-center">
              <input
                type="color"
                value={form.bgFrom}
                onChange={(e) => setField("bgFrom", e.target.value)}
                className="w-8 h-8 cursor-pointer rounded border border-border bg-transparent shrink-0"
              />
              <Input value={form.bgFrom} onChange={hexInput("bgFrom")} className="font-mono uppercase" maxLength={7} />
            </div>
          </div>
          <div className="flex-1 space-y-1">
            <p className="text-[11px] text-muted-foreground">{t("admin.brandBgTo")}</p>
            <div className="flex gap-2 items-center">
              <input
                type="color"
                value={form.bgTo}
                onChange={(e) => setField("bgTo", e.target.value)}
                className="w-8 h-8 cursor-pointer rounded border border-border bg-transparent shrink-0"
              />
              <Input value={form.bgTo} onChange={hexInput("bgTo")} className="font-mono uppercase" maxLength={7} />
            </div>
          </div>
        </div>
        <div className="space-y-1">
          <p className="text-[11px] text-muted-foreground">
            {t("admin.brandBgAngle")}: {form.bgAngle}°
          </p>
          <input
            type="range"
            min={0}
            max={360}
            value={form.bgAngle}
            onChange={(e) => setField("bgAngle", Number(e.target.value))}
            className="w-full accent-primary"
          />
        </div>
      </div>

      {/* Live preview */}
      <div
        className="rounded-xl border border-border/50 overflow-hidden"
        style={{ background: `linear-gradient(${form.bgAngle}deg, ${form.bgFrom}, ${form.bgTo})` }}
      >
        <div className="px-4 py-5 flex items-center gap-3">
          {form.logoUrl ? (
            <img src={form.logoUrl} alt="" className="h-8 w-8 object-contain rounded" />
          ) : (
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center text-sm font-black"
              style={{ backgroundColor: form.primaryHex + "33", color: form.primaryHex }}
            >
              {form.shopName.charAt(0)}
            </div>
          )}
          <span className="text-base font-black tracking-tight" style={{ color: form.primaryHex }}>
            {form.shopName}
          </span>
        </div>
        <div className="px-4 pb-4 flex gap-2">
          <div
            className="h-8 px-4 rounded-lg text-sm font-bold flex items-center"
            style={{ backgroundColor: form.primaryHex, color: "#0a0a0a" }}
          >
            {t("product.buy")}
          </div>
          <div
            className="h-8 px-4 rounded-lg text-sm font-bold flex items-center border"
            style={{ borderColor: form.primaryHex + "66", color: form.primaryHex }}
          >
            ♥
          </div>
        </div>
      </div>

      <Button onClick={handleSave} disabled={update.isPending} className="w-full">
        {update.isPending ? "…" : t("admin.save")}
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Settings tab (danger zone)
// ---------------------------------------------------------------------------

function SettingsTab() {
  const { t } = useI18n();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<Record<string, number> | null>(null);

  const handleReset = async () => {
    if (!password) return;
    setLoading(true);
    try {
      const res = await fetch("/api/settings/data-reset", {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err as { error?: string }).error ?? "Reset failed");
      }
      const data = await res.json() as { deleted: Record<string, number> };
      setResult(data.deleted);
      toast({ title: t("admin.dataResetSuccess") });
      setOpen(false);
      setPassword("");
    } catch (err) {
      toast({ title: (err as Error).message || t("admin.dataResetError"), variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 space-y-3">
        <h3 className="font-bold text-sm text-destructive">{t("admin.dataResetTitle")}</h3>
        <p className="text-xs text-muted-foreground leading-relaxed">{t("admin.dataResetWarn")}</p>
        <Button variant="destructive" size="sm" onClick={() => { setOpen(true); setResult(null); setPassword(""); }}>
          <Trash2 className="w-4 h-4 mr-1.5" />
          {t("admin.dataReset")}
        </Button>
      </div>

      {result && (
        <div className="rounded-xl border border-border/50 bg-card p-4 space-y-1">
          <p className="text-xs font-semibold text-muted-foreground mb-2">{t("admin.dataResetSuccess")}</p>
          {Object.entries(result).map(([table, count]) => (
            <div key={table} className="flex justify-between text-xs">
              <span className="text-muted-foreground font-mono">{table}</span>
              <span className="font-bold">{count} rows</span>
            </div>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={(v) => { if (!loading) setOpen(v); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-destructive">{t("admin.dataResetTitle")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{t("admin.dataResetWarn")}</p>
          <div className="space-y-2 mt-2">
            <Label className="text-xs font-semibold">{t("admin.dataResetPassword")}</Label>
            <Input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              onKeyDown={(e) => { if (e.key === "Enter" && password) handleReset(); }}
            />
          </div>
          <DialogFooter className="mt-4">
            <Button variant="outline" size="sm" disabled={loading} onClick={() => setOpen(false)}>
              {t("admin.cancel")}
            </Button>
            <Button variant="destructive" size="sm" disabled={loading || !password} onClick={handleReset}>
              {loading ? "…" : t("admin.dataResetConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
