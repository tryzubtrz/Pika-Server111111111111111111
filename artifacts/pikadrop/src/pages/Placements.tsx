import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Plus,
  Pencil,
  Trash2,
  Camera,
  MapPin,
  LocateFixed,
  CheckCircle2,
  Clock,
  AlertTriangle,
  X,
  PackageCheck,
} from "lucide-react";
import {
  useListMyPlacements,
  useCreatePlacement,
  useUpdatePlacement,
  useDeletePlacement,
  useListPendingPlacements,
  usePublishProduct,
  useReworkProduct,
  useListDistricts,
  getListMyPlacementsQueryKey,
  getListPendingPlacementsQueryKey,
} from "@workspace/api-client-react";
import type { Placement, PendingPlacement } from "@workspace/api-client-react";
import { useUpload } from "@workspace/object-storage-web";
import { useI18n } from "../lib/i18n";
import { storageUrl } from "../lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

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

/** A grid of photo thumbnails plus a camera/file button that uploads to storage. */
function PhotoUploadRow({
  label,
  hint,
  urls,
  max,
  onChange,
}: {
  label: string;
  hint?: string;
  urls: string[];
  max: number;
  onChange: (next: string[]) => void;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const { uploadFile, isUploading } = useUpload({
    onError: (e) => toast({ title: e.message, variant: "destructive" }),
  });
  const inputRef = React.useRef<HTMLInputElement>(null);

  const handleFiles = async (files: FileList | null) => {
    if (!files) return;
    const remaining = max - urls.length;
    const picked = Array.from(files).slice(0, remaining);
    const next = [...urls];
    for (const file of picked) {
      const res = await uploadFile(file);
      if (res) next.push(res.objectPath);
    }
    onChange(next);
    if (inputRef.current) inputRef.current.value = "";
  };

  return (
    <Field label={label} hint={hint}>
      <div className="flex flex-wrap gap-2">
        {urls.map((u, i) => (
          <div key={`${u}-${i}`} className="relative w-16 h-16">
            <img src={storageUrl(u)} className="w-16 h-16 rounded-lg object-cover border border-border/50" />
            <button
              type="button"
              onClick={() => onChange(urls.filter((_, idx) => idx !== i))}
              className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-destructive text-white flex items-center justify-center"
              aria-label="Remove"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ))}
        {urls.length < max && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={isUploading}
            className="w-16 h-16 rounded-lg border-2 border-dashed border-border flex items-center justify-center text-muted-foreground hover:text-primary hover:border-primary transition-colors disabled:opacity-50"
          >
            <Camera className="w-5 h-5" />
          </button>
        )}
      </div>
      {isUploading && <p className="text-[11px] text-primary mt-1">{t("placement.uploading")}</p>}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        capture="environment"
        multiple={max > 1}
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
    </Field>
  );
}

interface PlacementFormState {
  title: string;
  images: string[];
  locationPhotos: string[];
  quantityTotal: number;
  weightGrams: string;
  widthCm: string;
  heightCm: string;
  districtId: number;
  address: string;
  lat: string;
  lng: string;
  placementNote: string;
}

const emptyPlacement: PlacementFormState = {
  title: "",
  images: [],
  locationPhotos: [],
  quantityTotal: 1,
  weightGrams: "",
  widthCm: "",
  heightCm: "",
  districtId: 0,
  address: "",
  lat: "",
  lng: "",
  placementNote: "",
};

function PlacementForm({
  open,
  onOpenChange,
  editing,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  editing: Placement | null;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: districts } = useListDistricts();
  const createPlacement = useCreatePlacement();
  const updatePlacement = useUpdatePlacement();
  const [form, setForm] = useState<PlacementFormState>(emptyPlacement);
  const [locating, setLocating] = useState(false);

  React.useEffect(() => {
    if (!open) return;
    if (editing) {
      setForm({
        title: editing.title,
        images: editing.images,
        locationPhotos: editing.locationPhotos ?? [],
        quantityTotal: editing.quantityTotal,
        weightGrams: editing.weightGrams != null ? String(editing.weightGrams) : "",
        widthCm: editing.widthCm != null ? String(editing.widthCm) : "",
        heightCm: editing.heightCm != null ? String(editing.heightCm) : "",
        districtId: editing.districtId,
        address: editing.address,
        lat: String(editing.lat),
        lng: String(editing.lng),
        placementNote: editing.placementNote ?? "",
      });
    } else {
      setForm(emptyPlacement);
    }
  }, [open, editing]);

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: getListMyPlacementsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListPendingPlacementsQueryKey() });
  };

  const detectLocation = () => {
    if (!navigator.geolocation) {
      toast({ title: t("placement.gpsError"), variant: "destructive" });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((f) => ({
          ...f,
          lat: pos.coords.latitude.toFixed(6),
          lng: pos.coords.longitude.toFixed(6),
        }));
        setLocating(false);
      },
      () => {
        toast({ title: t("placement.gpsError"), variant: "destructive" });
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const handleSave = () => {
    if (form.images.length < 1) {
      toast({ title: t("placement.needPhoto"), variant: "destructive" });
      return;
    }
    if (!form.districtId) {
      toast({ title: t("placement.needDistrict"), variant: "destructive" });
      return;
    }
    const payload = {
      title: form.title.trim() || undefined,
      images: form.images,
      locationPhotos: form.locationPhotos,
      quantityTotal: Number(form.quantityTotal),
      weightGrams: Number(form.weightGrams),
      widthCm: Number(form.widthCm),
      heightCm: Number(form.heightCm),
      districtId: Number(form.districtId),
      address: form.address,
      lat: Number(form.lat) || 0,
      lng: Number(form.lng) || 0,
      placementNote: form.placementNote || undefined,
    };
    const opts = {
      onSuccess: () => {
        toast({ title: t("placement.saved") });
        onOpenChange(false);
        invalidate();
      },
      onError: () => toast({ title: t("placement.saveError"), variant: "destructive" }),
    };
    if (editing) {
      updatePlacement.mutate({ id: editing.id, data: payload }, opts);
    } else {
      createPlacement.mutate({ data: payload }, opts);
    }
  };

  const saving = createPlacement.isPending || updatePlacement.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{editing ? t("placement.edit") : t("placement.new")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <PhotoUploadRow
            label={t("placement.photos")}
            hint={t("placement.photosHint")}
            urls={form.images}
            max={6}
            onChange={(next) => setForm({ ...form, images: next })}
          />
          <Field label={t("placement.title")}>
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t("placement.quantity")}>
              <Input type="number" min={1} value={form.quantityTotal} onChange={(e) => setForm({ ...form, quantityTotal: Number(e.target.value) })} />
            </Field>
            <Field label={t("placement.weight")}>
              <Input inputMode="decimal" placeholder="0" value={form.weightGrams} onChange={(e) => { const v = e.target.value.replace(",", "."); if (v === "" || /^\d*\.?\d{0,3}$/.test(v)) setForm({ ...form, weightGrams: v }); }} />
            </Field>
            <Field label={t("placement.width")}>
              <Input inputMode="decimal" placeholder="0" value={form.widthCm} onChange={(e) => { const v = e.target.value.replace(",", "."); if (v === "" || /^\d*\.?\d{0,3}$/.test(v)) setForm({ ...form, widthCm: v }); }} />
            </Field>
            <Field label={t("placement.height")}>
              <Input inputMode="decimal" placeholder="0" value={form.heightCm} onChange={(e) => { const v = e.target.value.replace(",", "."); if (v === "" || /^\d*\.?\d{0,3}$/.test(v)) setForm({ ...form, heightCm: v }); }} />
            </Field>
          </div>
          <Field label={t("placement.district")} hint={t("placement.needDistrict")}>
            <Select value={form.districtId ? String(form.districtId) : ""} onValueChange={(v) => setForm({ ...form, districtId: Number(v) })}>
              <SelectTrigger>
                <SelectValue placeholder={t("placement.district")} />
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
          <Field label={t("placement.address")} hint={t("placement.addressHint")}>
            <Input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </Field>
          <Field label={t("placement.gps")}>
            <div className="flex gap-2">
              <Input inputMode="decimal" placeholder="lat" value={form.lat} onChange={(e) => setForm({ ...form, lat: e.target.value })} />
              <Input inputMode="decimal" placeholder="lng" value={form.lng} onChange={(e) => setForm({ ...form, lng: e.target.value })} />
            </div>
            <Button type="button" variant="outline" size="sm" className="mt-2 w-full" onClick={detectLocation} disabled={locating}>
              <LocateFixed className="w-3.5 h-3.5 mr-1" />
              {t("placement.getGps")}
            </Button>
          </Field>
          <PhotoUploadRow
            label={t("placement.stashPhotos")}
            hint={t("placement.stashPhotosHint")}
            urls={form.locationPhotos}
            max={2}
            onChange={(next) => setForm({ ...form, locationPhotos: next })}
          />
          <Field label={t("placement.note")} hint={t("placement.noteHint")}>
            <Textarea value={form.placementNote} onChange={(e) => setForm({ ...form, placementNote: e.target.value })} />
          </Field>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("placement.cancel")}
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {t("placement.save")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PlacementStatusBadge({ p }: { p: Placement }) {
  const { t } = useI18n();
  const sold = p.status === "published" && p.quantityRemaining < 1;
  if (sold) {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
        <PackageCheck className="w-3 h-3" /> {t("placement.statusSold")}
      </span>
    );
  }
  if (p.status === "published") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500">
        <CheckCircle2 className="w-3 h-3" /> {t("placement.statusPublished")}
      </span>
    );
  }
  if (p.status === "rework") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500">
        <AlertTriangle className="w-3 h-3" /> {t("placement.statusRework")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-500">
      <Clock className="w-3 h-3" /> {t("placement.statusPlaced")}
    </span>
  );
}

/** Full-screen panel shown to a location (field) sub-admin. */
export function LocationAdminPanel() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { data: placements, isLoading } = useListMyPlacements();
  const deletePlacement = useDeletePlacement();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Placement | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: getListMyPlacementsQueryKey() });

  return (
    <div className="space-y-3">
      <Button
        className="w-full"
        onClick={() => {
          setEditing(null);
          setOpen(true);
        }}
      >
        <Plus className="w-4 h-4 mr-1" /> {t("placement.new")}
      </Button>

      {isLoading ? (
        <p className="text-sm text-muted-foreground text-center py-8">{t("admin.loading")}</p>
      ) : !placements?.length ? (
        <p className="text-sm text-muted-foreground text-center py-8">{t("placement.empty")}</p>
      ) : (
        <div className="space-y-2">
          {placements.map((p) => {
            const editable = p.status !== "published";
            return (
              <div key={p.id} className="rounded-xl bg-card border border-border/50 p-3 flex gap-3">
                <img src={storageUrl(p.images[0] ?? "")} className="w-16 h-16 rounded-lg object-cover shrink-0" />
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-bold text-sm truncate">{p.title}</p>
                    <PlacementStatusBadge p={p} />
                  </div>
                  <p className="text-[11px] text-muted-foreground truncate flex items-center gap-1">
                    <MapPin className="w-3 h-3 shrink-0" /> {p.districtName}, {p.cityName}
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    {p.quantityTotal - p.quantityRemaining} {t("placement.sold")} · {p.quantityRemaining} {t("placement.remaining")}
                  </p>
                  {p.status === "rework" && p.reworkComment && (
                    <p className="text-[11px] text-amber-500 leading-snug">
                      {t("placement.reworkComment")}: {p.reworkComment}
                    </p>
                  )}
                </div>
                {editable && (
                  <div className="flex flex-col gap-1 shrink-0">
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7"
                      onClick={() => {
                        setEditing(p);
                        setOpen(true);
                      }}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-destructive"
                      onClick={() => deletePlacement.mutate({ id: p.id }, { onSuccess: invalidate })}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <PlacementForm open={open} onOpenChange={setOpen} editing={editing} />
    </div>
  );
}

/** A single pending placement card with a publish form + rework action (sales admin). */
function PendingCard({ p }: { p: PendingPlacement }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const publish = usePublishProduct();
  const rework = useReworkProduct();
  const [title, setTitle] = useState(p.title === "Нове розміщення" ? "" : p.title);
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [discount, setDiscount] = useState(0);
  const [reworkOpen, setReworkOpen] = useState(false);
  const [reworkComment, setReworkComment] = useState("");

  const invalidate = () => queryClient.invalidateQueries({ queryKey: getListPendingPlacementsQueryKey() });

  const handlePublish = () => {
    if (!title.trim() || !description.trim() || !/^\d+(\.\d{1,2})?$/.test(price) || Number(price) <= 0) {
      toast({ title: t("placement.publishError"), variant: "destructive" });
      return;
    }
    publish.mutate(
      {
        id: p.id,
        data: {
          title: title.trim(),
          description: description.trim(),
          price: Number(price),
          currency: currency.trim() || "USD",
          discountPercent: Number(discount),
        },
      },
      {
        onSuccess: () => {
          toast({ title: t("placement.statusPublished") });
          invalidate();
        },
        onError: () => toast({ title: t("placement.publishError"), variant: "destructive" }),
      },
    );
  };

  const handleRework = () => {
    if (!reworkComment.trim()) return;
    rework.mutate(
      { id: p.id, data: { comment: reworkComment.trim() } },
      {
        onSuccess: () => {
          setReworkOpen(false);
          setReworkComment("");
          invalidate();
        },
        onError: () => toast({ title: t("placement.reworkError"), variant: "destructive" }),
      },
    );
  };

  return (
    <div className="rounded-xl bg-card border border-border/50 p-3 space-y-3">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {p.images.map((img, i) => (
          <img key={`${img}-${i}`} src={storageUrl(img)} className="w-20 h-20 rounded-lg object-cover shrink-0" />
        ))}
      </div>
      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>{p.districtName}, {p.cityName}</span>
        <span>
          {p.quantityTotal} pcs · {p.weightGrams ?? 0}g
        </span>
      </div>
      {p.placedByUsername && (
        <p className="text-[11px] text-muted-foreground">
          {t("placement.placedBy")}: {p.placedByUsername}
        </p>
      )}
      {p.status === "rework" && p.reworkComment && (
        <p className="text-[11px] text-amber-500 leading-snug">
          {t("placement.reworkComment")}: {p.reworkComment}
        </p>
      )}

      <div className="space-y-2 border-t border-border/50 pt-3">
        <Field label={t("placement.publishTitle")}>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label={t("placement.publishDescription")}>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className="grid grid-cols-3 gap-2">
          <Field label={t("placement.publishPrice")}>
            <Input
              inputMode="decimal"
              placeholder="0.00"
              value={price}
              onChange={(e) => {
                const v = e.target.value.replace(",", ".");
                if (v === "" || /^\d*\.?\d{0,2}$/.test(v)) setPrice(v);
              }}
            />
          </Field>
          <Field label={t("placement.publishCurrency")}>
            <Input value={currency} onChange={(e) => setCurrency(e.target.value)} />
          </Field>
          <Field label={t("placement.publishDiscount")}>
            <Input type="number" min={0} max={100} value={discount} onChange={(e) => setDiscount(Number(e.target.value))} />
          </Field>
        </div>
        <div className="flex gap-2">
          <Button className="flex-1" size="sm" onClick={handlePublish} disabled={publish.isPending}>
            <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> {t("placement.publish")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => setReworkOpen(true)}>
            <AlertTriangle className="w-3.5 h-3.5 mr-1" /> {t("placement.rework")}
          </Button>
        </div>
      </div>

      <Dialog open={reworkOpen} onOpenChange={setReworkOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("placement.reworkPrompt")}</DialogTitle>
          </DialogHeader>
          <Textarea value={reworkComment} onChange={(e) => setReworkComment(e.target.value)} rows={4} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setReworkOpen(false)}>
              {t("placement.cancel")}
            </Button>
            <Button onClick={handleRework} disabled={rework.isPending || !reworkComment.trim()}>
              {t("placement.rework")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** The "New placements" review queue for sales admins (and the owner). */
export function PendingPlacementsTab() {
  const { t } = useI18n();
  const { data: pending, isLoading } = useListPendingPlacements();

  if (isLoading) return <p className="text-sm text-muted-foreground text-center py-8">{t("admin.loading")}</p>;
  if (!pending?.length) return <p className="text-sm text-muted-foreground text-center py-8">{t("placement.pendingEmpty")}</p>;

  return (
    <div className="space-y-3">
      {pending.map((p) => (
        <PendingCard key={p.id} p={p} />
      ))}
    </div>
  );
}
