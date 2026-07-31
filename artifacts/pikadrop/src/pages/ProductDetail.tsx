import React, { useState, useCallback, useRef } from "react";
import { useParams, Link } from "wouter";
import { ArrowLeft, Heart, MapPin, Star, Loader2, Lock, Navigation, Wallet, Package, Clock, CheckCircle2, Gift, Camera, X, ZoomIn } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { useUpload } from "@workspace/object-storage-web";
import {
  useGetProduct,
  useListReviews,
  useCreateReview,
  useCreateProductCryptoInvoice,
  usePayWithBalance,
  useGetMyWallet,
  useCreateDeliveryRequest,
  useListMyDeliveryRequests,
  useClaimFreeProduct,
  useGetActiveOrders,
  useCancelActiveOrder,
  validateDiscount,
  getGetProductQueryKey,
  getListReviewsQueryKey,
  getListProductsQueryKey,
  getGetMyWalletQueryKey,
  getListMyDeliveryRequestsQueryKey,
  getGetActiveOrdersQueryKey,
  type CreateCryptoInvoiceResponse,
  type ActiveOrder,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useI18n } from "../lib/i18n";
import { useWishlist } from "../lib/wishlist";
import { formatPrice, storageUrl } from "../lib/utils";
import CryptoPaymentSheet from "../components/CryptoPaymentSheet";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";

export default function ProductDetail() {
  const { id } = useParams<{ id: string }>();
  const productId = Number(id);
  const { t } = useI18n();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const wishlist = useWishlist();

  const { data: product, isLoading } = useGetProduct(productId);
  const { data: reviews } = useListReviews(productId);
  const { data: wallet } = useGetMyWallet();
  const { data: myDeliveries } = useListMyDeliveryRequests();
  const { data: activeOrders, isLoading: ordersLoading } = useGetActiveOrders();
  const cancelOrder = useCancelActiveOrder();
  const createInvoice = useCreateProductCryptoInvoice();
  const payWithBalance = usePayWithBalance();
  const createReview = useCreateReview();

  // Active crypto payment for this specific product (if any) — used to show "Continue payment"
  const activeOrderForProduct: ActiveOrder | null =
    activeOrders?.find((o) => o.productId === productId) ?? null;

  const activeDeliveryRequest = myDeliveries?.find(
    (dr) => dr.productId === productId && dr.status !== "delivered",
  ) ?? null;

  const claimFree = useClaimFreeProduct();
  const [checkoutPending, setCheckoutPending] = useState(false);
  const [balancePending, setBalancePending] = useState(false);
  const [claimPending, setClaimPending] = useState(false);
  const [invoice, setInvoice] = useState<CreateCryptoInvoiceResponse | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [payNetwork, setPayNetwork] = useState<"ton" | "tron">("tron");

  const [deliverySheetOpen, setDeliverySheetOpen] = useState(false);
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryGpsLabel, setDeliveryGpsLabel] = useState<string | null>(null);
  const [deliverySuccess, setDeliverySuccess] = useState(false);
  const createDeliveryRequest = useCreateDeliveryRequest();

  const handleUseGps = useCallback(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const label = `${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`;
        setDeliveryAddress(label);
        setDeliveryGpsLabel(label);
      },
      () => {},
      { enableHighAccuracy: true, timeout: 8000 },
    );
  }, []);

  const handleDeliverySubmit = async () => {
    const trimmed = deliveryAddress.trim();
    if (trimmed.length < 5) return;
    try {
      await createDeliveryRequest.mutateAsync({ data: { productId, addressText: trimmed } });
      setDeliverySuccess(true);
      queryClient.invalidateQueries({ queryKey: getListMyDeliveryRequestsQueryKey() });
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const code = (err as { data?: { code?: string } })?.data?.code;
      toast({
        title:
          status === 409 || code === "already_active"
            ? t("delivery.alreadyActive")
            : t("delivery.error"),
        variant: "destructive",
      });
    }
  };

  const [activeImage, setActiveImage] = useState(0);

  const [reviewName, setReviewName] = useState("");
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewPhotos, setReviewPhotos] = useState<string[]>([]);
  const reviewPhotoInputRef = useRef<HTMLInputElement>(null);
  const [lightboxPhoto, setLightboxPhoto] = useState<string | null>(null);

  const MAX_REVIEW_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB

  const { uploadFile, isUploading: isPhotoUploading } = useUpload({
    prefix: "reviews",
    onError: (e) => toast({ title: e.message, variant: "destructive" }),
  });

  const [codeInput, setCodeInput] = useState("");
  const [appliedCode, setAppliedCode] = useState<string | null>(null);
  const [codePercent, setCodePercent] = useState(0);
  const [codeChecking, setCodeChecking] = useState(false);
  const [codeError, setCodeError] = useState(false);

  if (isLoading) {
    return (
      <div className="p-4 space-y-4">
        <Skeleton className="w-full aspect-square rounded-2xl bg-card" />
        <Skeleton className="h-8 w-2/3 bg-card" />
        <Skeleton className="h-20 w-full bg-card" />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="flex-1 flex items-center justify-center text-muted-foreground">
        {t("product.notFound")}
      </div>
    );
  }

  const basePrice = product.price * (1 - (product.discountPercent ?? 0) / 100);
  const finalPrice = basePrice * (1 - codePercent / 100);
  const soldOut = product.quantityRemaining <= 0;

  const handleApplyCode = async () => {
    const code = codeInput.trim();
    if (!code) return;
    setCodeChecking(true);
    setCodeError(false);
    try {
      const result = await validateDiscount(code);
      if (result.valid) {
        setAppliedCode(code);
        setCodePercent(result.percent ?? 0);
        setCodeError(false);
      } else {
        setAppliedCode(null);
        setCodePercent(0);
        setCodeError(true);
      }
    } catch {
      setAppliedCode(null);
      setCodePercent(0);
      setCodeError(true);
    } finally {
      setCodeChecking(false);
    }
  };

  const handleBuy = async () => {
    setCheckoutPending(true);
    try {
      const result = await createInvoice.mutateAsync({
        id: productId,
        data: { network: payNetwork, ...(appliedCode ? { discountCode: appliedCode } : {}) },
      });
      // Show the TON payment sheet. The order is finalized server-side once the
      // read-only poller sees the matching on-chain USDT transfer.
      setInvoice(result);
      setSheetOpen(true);
    } catch (err) {
      const status = (err as { status?: number })?.status;
      const code = (err as { data?: { code?: string } })?.data?.code;
      if (status === 429 && code === "too_many_pending") {
        toast({ title: t("product.tooManyPending"), variant: "destructive" });
      } else if (status === 429 && code === "rate_limited") {
        toast({ title: t("product.rateLimited"), variant: "destructive" });
      } else {
        toast({ title: t("product.purchaseFailed"), variant: "destructive" });
      }
    } finally {
      setCheckoutPending(false);
    }
  };

  const handlePaid = () => {
    toast({ title: t("pay.success") });
    queryClient.invalidateQueries({ queryKey: getGetProductQueryKey(productId) });
    queryClient.invalidateQueries({ queryKey: getListProductsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getGetMyWalletQueryKey() });
  };

  const handlePayWithBalance = async () => {
    setBalancePending(true);
    try {
      await payWithBalance.mutateAsync({
        id: productId,
        data: appliedCode ? { discountCode: appliedCode } : {},
      });
      toast({ title: t("product.paidWithBalance") });
      queryClient.invalidateQueries({ queryKey: getGetProductQueryKey(productId) });
      queryClient.invalidateQueries({ queryKey: getListProductsQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetMyWalletQueryKey() });
    } catch (err) {
      const code = (err as { data?: { code?: string } })?.data?.code;
      toast({
        title:
          code === "insufficient_balance"
            ? t("product.payBalanceInsufficient")
            : code === "soldout"
              ? t("product.soldOut")
              : t("product.purchaseFailed"),
        variant: "destructive",
      });
    } finally {
      setBalancePending(false);
    }
  };

  const openDirections = (lat: number, lng: number) => {
    const tg = (window as any).Telegram?.WebApp;
    const platform: string = tg?.platform ?? "";
    const isApple =
      platform === "ios" ||
      platform === "macos" ||
      /iphone|ipad|ipod|macintosh/i.test(navigator.userAgent);
    const url = isApple
      ? `https://maps.apple.com/?daddr=${lat},${lng}&dirflg=w`
      : `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=walking&dir_action=navigate`;
    if (tg?.openLink) {
      tg.openLink(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const handleReviewPhotoFiles = async (files: FileList | null) => {
    if (!files) return;
    const remaining = 3 - reviewPhotos.length;
    const picked = Array.from(files).slice(0, remaining);
    const next = [...reviewPhotos];
    for (const file of picked) {
      if (file.size > MAX_REVIEW_PHOTO_BYTES) {
        toast({ title: t("product.photoTooLarge"), variant: "destructive" });
        continue;
      }
      const res = await uploadFile(file);
      if (res) next.push(res.objectPath);
    }
    setReviewPhotos(next);
    if (reviewPhotoInputRef.current) reviewPhotoInputRef.current.value = "";
  };

  const handleSubmitReview = () => {
    if (!reviewName.trim() || !reviewComment.trim()) return;
    createReview.mutate(
      {
        id: productId,
        data: {
          authorName: reviewName,
          rating: reviewRating,
          comment: reviewComment,
          photos: reviewPhotos.length > 0 ? reviewPhotos : undefined,
        },
      },
      {
        onSuccess: () => {
          setReviewName("");
          setReviewComment("");
          setReviewPhotos([]);
          setReviewRating(5);
          queryClient.invalidateQueries({ queryKey: getListReviewsQueryKey(productId) });
        },
      },
    );
  };

  return (
    <>
    {/* Lightbox for review photos */}
    <Dialog open={!!lightboxPhoto} onOpenChange={(open) => !open && setLightboxPhoto(null)}>
      <DialogContent className="max-w-[95vw] p-2 bg-black/90 border-0 flex items-center justify-center">
        {lightboxPhoto && (
          <img src={lightboxPhoto} className="max-h-[85vh] max-w-full object-contain rounded-lg" />
        )}
      </DialogContent>
    </Dialog>
    <div className="flex-1 flex flex-col pb-24">
      <div className="relative">
        <div className="aspect-square w-full bg-black/40 overflow-hidden">
          <img
            src={storageUrl(product.images[activeImage] ?? "")}
            alt={product.title}
            className="w-full h-full object-cover"
          />
        </div>
        <Link
          href="/catalog"
          className="absolute top-4 left-4 w-10 h-10 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center"
        >
          <ArrowLeft className="w-5 h-5 text-white" />
        </Link>
        <button
          onClick={() => wishlist.toggle(product.id)}
          className="absolute top-4 right-4 w-10 h-10 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center"
        >
          <Heart className={`w-5 h-5 ${wishlist.has(product.id) ? "fill-primary text-primary" : "text-white"}`} />
        </button>
        {product.images.length > 1 && (
          <div className="absolute bottom-3 left-0 right-0 flex justify-center gap-1.5">
            {product.images.map((_, i) => (
              <button
                key={i}
                onClick={() => setActiveImage(i)}
                className={`w-1.5 h-1.5 rounded-full ${i === activeImage ? "bg-primary w-4" : "bg-white/40"} transition-all`}
              />
            ))}
          </div>
        )}
      </div>

      <div className="px-4 pt-4 space-y-5">
        <div>
          <h1 className="text-2xl font-display font-black leading-tight">{product.title}</h1>
          <div className="flex items-center gap-1 text-sm text-muted-foreground mt-1">
            <MapPin className="w-3.5 h-3.5" />
            {product.districtName}, {product.cityName}, {product.countryName}
          </div>
        </div>

        <div className="flex items-end justify-between">
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-mono font-black text-primary">
              {formatPrice(finalPrice)} {product.currency}
            </span>
            {(product.discountPercent ?? 0) > 0 && (
              <span className="text-sm line-through text-muted-foreground font-mono">
                {formatPrice(product.price)} {product.currency}
              </span>
            )}
          </div>
          <span className="text-xs font-mono text-muted-foreground">
            {product.quantityRemaining} {t("product.remaining")}
          </span>
        </div>

        <p className="text-sm text-foreground/80 leading-relaxed">{product.description}</p>

        <div className="text-center">
          <div className="rounded-xl bg-card border border-border/50 py-2 px-4 inline-block">
            <p className="text-[10px] text-muted-foreground uppercase">{t("product.weight")}</p>
            <p className="font-mono font-bold text-sm">{product.weightGrams}g</p>
          </div>
        </div>

        {product.locationUnlocked && product.lat !== undefined && product.lng !== undefined ? (
          <div className="rounded-2xl overflow-hidden border border-border/50">
            {product.locationPhoto && (
              <img src={storageUrl(product.locationPhoto)} alt="location" className="w-full h-36 object-cover" />
            )}
            {product.locationPhotos?.map((ph, i) => (
              <img key={`${ph}-${i}`} src={storageUrl(ph)} alt="stash" className="w-full h-36 object-cover" />
            ))}
            <iframe
              title="drop-location"
              src={`https://www.openstreetmap.org/export/embed.html?bbox=${product.lng - 0.005},${product.lat - 0.005},${product.lng + 0.005},${product.lat + 0.005}&layer=mapnik&marker=${product.lat},${product.lng}`}
              className="w-full h-44 border-0 bg-card"
              loading="lazy"
            />
            <div className="p-3 bg-card space-y-2">
              <div className="space-y-1">
                <p className="text-[10px] uppercase tracking-widest text-primary font-bold">
                  {t("product.address")}
                </p>
                <p className="text-sm">{product.address}</p>
                <p className="text-[11px] font-mono text-muted-foreground">
                  {product.lat.toFixed(4)}, {product.lng.toFixed(4)}
                </p>
              </div>
              <Button
                className="w-full h-11 rounded-xl font-bold"
                onClick={() => openDirections(product.lat!, product.lng!)}
              >
                <Navigation className="w-4 h-4 mr-1.5" />
                {t("product.route")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl overflow-hidden border border-border/50 bg-card p-6 flex flex-col items-center text-center gap-2">
            <Lock className="w-7 h-7 text-primary" />
            <p className="text-sm font-bold">{t("product.locationLockedTitle")}</p>
            <p className="text-xs text-muted-foreground">{t("product.locationLockedHint")}</p>
          </div>
        )}

        {!soldOut && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <Input
                placeholder={t("product.discountCode")}
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(e.target.value.toUpperCase());
                  setCodeError(false);
                }}
                className="uppercase font-mono tracking-wider"
              />
              <Button
                variant="outline"
                className="shrink-0"
                disabled={codeChecking || !codeInput.trim()}
                onClick={handleApplyCode}
              >
                {codeChecking ? <Loader2 className="w-4 h-4 animate-spin" /> : t("product.applyCode")}
              </Button>
            </div>
            {appliedCode && codePercent > 0 && (
              <p className="text-xs font-bold text-primary">
                {t("product.codeApplied").replace("{p}", String(codePercent))}
              </p>
            )}
            {codeError && (
              <p className="text-xs font-bold text-red-500">{t("product.codeInvalid")}</p>
            )}
          </div>
        )}

        {/* Active order banner — shown when the buyer already has a pending payment for this product */}
        {!product.freeClaimable && !soldOut && activeOrderForProduct && (
          <div className="space-y-2">
            <Button
              className="w-full h-14 text-lg font-black rounded-2xl"
              onClick={() => {
                // Re-open the existing invoice in the payment sheet
                setInvoice(activeOrderForProduct as unknown as CreateCryptoInvoiceResponse);
                setSheetOpen(true);
              }}
            >
              {t("pay.resume")}
            </Button>
          </div>
        )}

        {/* Network selector + buy buttons — hidden when this drop is claimable for free, there's an active order, or orders are still loading */}
        {!product.freeClaimable && !soldOut && !ordersLoading && !activeOrderForProduct && (
          <div className="space-y-1.5">
            <p className="text-[10px] uppercase tracking-widest text-muted-foreground">
              {t("pay.selectNetwork")}
            </p>
            <div className="grid grid-cols-2 gap-2">
              {(["tron", "ton"] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setPayNetwork(n)}
                  className={`h-11 rounded-xl border text-sm font-bold transition-colors ${
                    payNetwork === n
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border/60 bg-card text-muted-foreground"
                  }`}
                >
                  USDT · {n === "tron" ? "TRON" : "TON"}
                </button>
              ))}
            </div>
          </div>
        )}

        {ordersLoading ? (
          <div className="h-14 rounded-2xl bg-muted/50 animate-pulse" />
        ) : !product.freeClaimable && !activeOrderForProduct && (
          <Button
            className="w-full h-14 text-lg font-black rounded-2xl"
            disabled={soldOut || checkoutPending || balancePending}
            onClick={handleBuy}
          >
            {checkoutPending ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : soldOut ? (
              t("product.soldOut")
            ) : (
              <>
                {t("product.buyNow")} · {formatPrice(finalPrice)} {product.currency}
              </>
            )}
          </Button>
        )}

        {ordersLoading ? (
          <div className="h-12 rounded-2xl bg-muted/50 animate-pulse" />
        ) : !product.freeClaimable && !soldOut && !activeOrderForProduct && wallet && (
          <Button
            variant="outline"
            className="w-full h-12 font-bold rounded-2xl gap-2"
            disabled={checkoutPending || balancePending}
            onClick={handlePayWithBalance}
          >
            {balancePending ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <>
                <Wallet className="w-4 h-4" />
                {t("product.payBalance")} · $
                {(wallet.balanceUsd ?? 0).toFixed(2)}
              </>
            )}
          </Button>
        )}

        {/* Free newcomer claim button — shown INSTEAD of buy controls */}
        {product.freeClaimable && !soldOut && (
          <Button
            className="w-full h-14 text-lg font-black rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white gap-2"
            disabled={claimPending || checkoutPending || balancePending}
            onClick={async () => {
              setClaimPending(true);
              try {
                await claimFree.mutateAsync({ id: productId });
                toast({ title: t("product.claimSuccess") });
                queryClient.invalidateQueries({ queryKey: getGetProductQueryKey(productId) });
                queryClient.invalidateQueries({ queryKey: getListProductsQueryKey() });
              } catch (err) {
                const code = (err as { data?: { code?: string } })?.data?.code;
                toast({
                  title:
                    code === "already_claimed"
                      ? t("product.alreadyClaimed")
                      : code === "not_newcomer"
                        ? t("product.notNewcomer")
                        : code === "soldout"
                          ? t("product.soldOut")
                          : t("product.purchaseFailed"),
                  variant: "destructive",
                });
              } finally {
                setClaimPending(false);
              }
            }}
          >
            {claimPending ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <>
                <Gift className="w-5 h-5" />
                {t("product.claimFree")}
              </>
            )}
          </Button>
        )}

        {/* Delivery request button — or active-request status chip */}
        {activeDeliveryRequest ? (
          <Link href="/purchases">
            <div className="w-full rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Package className="w-4 h-4 text-primary shrink-0" />
                <span className="text-sm font-bold text-primary truncate">
                  {t("delivery.alreadyActive")}
                </span>
              </div>
              <span className="flex items-center gap-1.5 shrink-0">
                {activeDeliveryRequest.status === "pending" && (
                  <Clock className="w-3.5 h-3.5 text-amber-400" />
                )}
                {(activeDeliveryRequest.status === "ready" || activeDeliveryRequest.status === "paid") && (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                )}
                <span className="text-xs font-bold text-muted-foreground">
                  {t("delivery.viewRequest")}
                </span>
              </span>
            </div>
          </Link>
        ) : (
          <Button
            variant="outline"
            className="w-full h-12 font-bold rounded-2xl gap-2 border-primary/40 text-primary"
            onClick={() => { setDeliverySuccess(false); setDeliverySheetOpen(true); }}
          >
            <Package className="w-4 h-4" />
            {t("delivery.orderBtn")}
          </Button>
        )}

        {/* Delivery bottom sheet */}
        {!activeDeliveryRequest && deliverySheetOpen && (
          <div className="fixed inset-0 z-50 flex items-end" onClick={() => setDeliverySheetOpen(false)}>
            <div
              className="w-full bg-background rounded-t-3xl border-t border-border/60 p-6 space-y-4 animate-in slide-in-from-bottom-8 duration-300"
              onClick={(e) => e.stopPropagation()}
            >
              <h2 className="text-lg font-display font-black">{t("delivery.title")}</h2>
              {deliverySuccess ? (
                <div className="space-y-2 text-center py-4">
                  <p className="text-2xl">✅</p>
                  <p className="font-bold text-primary">{t("delivery.success")}</p>
                  <p className="text-sm text-muted-foreground">{t("delivery.successHint")}</p>
                  <Button className="w-full mt-2" onClick={() => setDeliverySheetOpen(false)}>
                    OK
                  </Button>
                </div>
              ) : (
                <>
                  <div className="space-y-2">
                    <label className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">
                      {t("delivery.addressLabel")}
                    </label>
                    <Textarea
                      value={deliveryAddress}
                      onChange={(e) => { setDeliveryAddress(e.target.value); setDeliveryGpsLabel(null); }}
                      placeholder={t("delivery.addressPlaceholder")}
                      className="min-h-[80px]"
                    />
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={handleUseGps}
                  >
                    <Navigation className="w-3.5 h-3.5" />
                    {deliveryGpsLabel ? t("delivery.gpsSet") : t("delivery.useGps")}
                  </Button>
                  <Button
                    className="w-full h-12 font-bold rounded-xl"
                    disabled={deliveryAddress.trim().length < 5 || createDeliveryRequest.isPending}
                    onClick={handleDeliverySubmit}
                  >
                    {createDeliveryRequest.isPending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      t("delivery.submit")
                    )}
                  </Button>
                </>
              )}
            </div>
          </div>
        )}

        <CryptoPaymentSheet
          invoice={invoice}
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          onPaid={handlePaid}
          onCancelled={() => {
            // Refresh active orders so the "Continue payment" banner disappears
            queryClient.invalidateQueries({ queryKey: getGetActiveOrdersQueryKey() });
          }}
        />

        <div className="space-y-3 pt-2">
          <h2 className="font-display font-bold text-lg">{t("product.reviews")}</h2>
          {(!reviews || reviews.length === 0) && (
            <p className="text-sm text-muted-foreground">{t("product.noReviews")}</p>
          )}
          <div className="space-y-3">
            {reviews?.map((r) => (
              <div key={r.id} className="rounded-xl bg-card border border-border/50 p-3 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm">{r.authorName}</span>
                  <div className="flex items-center gap-0.5">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star
                        key={i}
                        className={`w-3.5 h-3.5 ${i < r.rating ? "fill-primary text-primary" : "text-muted-foreground/30"}`}
                      />
                    ))}
                  </div>
                </div>
                <p className="text-sm text-foreground/80">{r.comment}</p>
                {/* Multi-photo strip (new) or legacy single photo */}
                {(r.photos && r.photos.length > 0) ? (
                  <div className="flex gap-1.5 mt-1 overflow-x-auto pb-1">
                    {r.photos.map((ph, i) => (
                      <button
                        key={`${ph}-${i}`}
                        type="button"
                        onClick={() => setLightboxPhoto(storageUrl(ph))}
                        className="flex-none relative"
                      >
                        <img
                          src={storageUrl(ph)}
                          className="rounded-lg h-24 w-24 object-cover border border-border/50"
                        />
                        <span className="absolute inset-0 flex items-center justify-center opacity-0 hover:opacity-100 bg-black/30 rounded-lg transition-opacity">
                          <ZoomIn className="w-5 h-5 text-white" />
                        </span>
                      </button>
                    ))}
                  </div>
                ) : r.photo ? (
                  <button
                    type="button"
                    onClick={() => setLightboxPhoto(storageUrl(r.photo!))}
                    className="relative mt-1"
                  >
                    <img src={storageUrl(r.photo)} className="rounded-lg max-h-40 object-cover" />
                    <span className="absolute inset-0 flex items-center justify-center opacity-0 hover:opacity-100 bg-black/30 rounded-lg transition-opacity">
                      <ZoomIn className="w-5 h-5 text-white" />
                    </span>
                  </button>
                ) : null}
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-card border border-border/50 p-3 space-y-2 mt-4">
            <p className="font-bold text-sm">{t("product.addReview")}</p>
            <Input
              placeholder={t("product.yourName")}
              value={reviewName}
              onChange={(e) => setReviewName(e.target.value)}
            />
            <div className="flex items-center gap-1">
              {Array.from({ length: 5 }).map((_, i) => (
                <button key={i} onClick={() => setReviewRating(i + 1)}>
                  <Star
                    className={`w-5 h-5 ${i < reviewRating ? "fill-primary text-primary" : "text-muted-foreground/30"}`}
                  />
                </button>
              ))}
            </div>
            <Textarea
              placeholder={t("product.comment")}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
            />

            {/* Multi-photo picker — up to 3 photos uploaded to object storage */}
            <div className="space-y-1.5">
              <p className="text-[11px] text-muted-foreground">{t("product.photoLimit")}</p>
              <div className="flex flex-wrap gap-2">
                {reviewPhotos.map((path, i) => (
                  <div key={`${path}-${i}`} className="relative w-16 h-16">
                    <img src={storageUrl(path)} className="w-16 h-16 rounded-lg object-cover border border-border/50" />
                    <button
                      type="button"
                      onClick={() => setReviewPhotos(reviewPhotos.filter((_, idx) => idx !== i))}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-destructive text-white flex items-center justify-center"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
                {reviewPhotos.length < 3 && (
                  <button
                    type="button"
                    disabled={isPhotoUploading}
                    onClick={() => reviewPhotoInputRef.current?.click()}
                    className="w-16 h-16 rounded-lg border-2 border-dashed border-border flex items-center justify-center text-muted-foreground hover:text-primary hover:border-primary transition-colors disabled:opacity-50"
                  >
                    {isPhotoUploading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Camera className="w-5 h-5" />
                    )}
                  </button>
                )}
              </div>
              <input
                ref={reviewPhotoInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => handleReviewPhotoFiles(e.target.files)}
              />
            </div>

            <Button
              className="w-full"
              disabled={createReview.isPending || isPhotoUploading || !reviewName.trim() || !reviewComment.trim()}
              onClick={handleSubmitReview}
            >
              {createReview.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : t("product.submit")}
            </Button>
          </div>
        </div>
      </div>
    </div>
    </>
  );
}
