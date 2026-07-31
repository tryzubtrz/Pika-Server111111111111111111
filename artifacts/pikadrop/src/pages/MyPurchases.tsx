import { useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { BadgeStrip } from "../components/BadgeStrip";
import { Package, Clock, XCircle, CheckCircle2, ChevronRight, Wallet, Truck } from "lucide-react";
import {
  useListMyPurchases,
  useListMyDeliveryRequests,
  useExtendCryptoInvoice,
  getListMyPurchasesQueryKey,
  getListMyDeliveryRequestsQueryKey,
  type Purchase,
  type DeliveryRequest,
  type CreateCryptoInvoiceResponse,
  type CreateCryptoInvoiceResponseNetwork,
} from "@workspace/api-client-react";
import { useI18n } from "../lib/i18n";
import { formatPrice } from "../lib/utils";
import { Button } from "@/components/ui/button";
import CryptoPaymentSheet from "../components/CryptoPaymentSheet";

function StatusBadge({ status }: { status: Purchase["status"] }) {
  const { t } = useI18n();
  if (status === "paid") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-emerald-400 bg-emerald-400/10 px-2 py-1 rounded-full">
        <CheckCircle2 className="w-3 h-3" />
        {t("purchases.paid")}
      </span>
    );
  }
  if (status === "expired") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-red-400 bg-red-400/10 px-2 py-1 rounded-full">
        <XCircle className="w-3 h-3" />
        {t("purchases.expired")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-amber-400 bg-amber-400/10 px-2 py-1 rounded-full">
      <Clock className="w-3 h-3" />
      {t("purchases.awaiting")}
    </span>
  );
}

function DeliveryStatusBadge({ status }: { status: DeliveryRequest["status"] }) {
  const { t } = useI18n();
  if (status === "delivered") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-emerald-400 bg-emerald-400/10 px-2 py-1 rounded-full">
        <CheckCircle2 className="w-3 h-3" />
        {t("admin.deliveryStatusDelivered")}
      </span>
    );
  }
  if (status === "paid") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-blue-400 bg-blue-400/10 px-2 py-1 rounded-full">
        <CheckCircle2 className="w-3 h-3" />
        {t("admin.deliveryStatusPaid")}
      </span>
    );
  }
  if (status === "ready") {
    return (
      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-violet-400 bg-violet-400/10 px-2 py-1 rounded-full">
        <Wallet className="w-3 h-3" />
        {t("admin.deliveryStatusReady")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-amber-400 bg-amber-400/10 px-2 py-1 rounded-full">
      <Clock className="w-3 h-3" />
      {t("admin.deliveryStatusPending")}
    </span>
  );
}

/** Build the payment-sheet invoice from an awaiting purchase so the buyer can
 *  resume paying the EXISTING invoice instead of creating a new one (which would
 *  hit the pending-invoice cap). */
function toInvoice(p: Purchase): CreateCryptoInvoiceResponse | null {
  if (
    p.status !== "awaiting" ||
    !p.code ||
    !p.address ||
    p.amountUsdt == null ||
    !p.network ||
    !p.expiresAt
  ) {
    return null;
  }
  return {
    address: p.address,
    amount: p.amountUsdt,
    code: p.code,
    network: p.network as CreateCryptoInvoiceResponseNetwork,
    expiresAt: p.expiresAt,
    fiatAmount: Number(p.amount),
    fiatCurrency: p.currency,
    referralDiscountPercent: p.referralDiscountPercent ?? 0,
  };
}

/** Build invoice from a ready delivery request so the buyer can pay via the existing invoice. */
function toDeliveryInvoice(dr: DeliveryRequest): CreateCryptoInvoiceResponse | null {
  if (
    dr.status !== "ready" ||
    !dr.invoiceCode ||
    !dr.invoiceAddress ||
    dr.invoiceAmountUsdt == null ||
    !dr.invoiceNetwork ||
    !dr.invoiceExpiresAt ||
    new Date(dr.invoiceExpiresAt) <= new Date()
  ) {
    return null;
  }
  return {
    address: dr.invoiceAddress,
    amount: dr.invoiceAmountUsdt,
    code: dr.invoiceCode,
    network: dr.invoiceNetwork as CreateCryptoInvoiceResponseNetwork,
    expiresAt: dr.invoiceExpiresAt ? new Date(dr.invoiceExpiresAt).toISOString() : "",
    fiatAmount: dr.invoiceFiatAmount ?? 0,
    fiatCurrency: dr.invoiceFiatCurrency ?? "USD",
    referralDiscountPercent: 0,
  };
}

export default function MyPurchases() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { data: purchases, isLoading: purchasesLoading } = useListMyPurchases();
  const { data: deliveryRequests, isLoading: deliveryLoading } = useListMyDeliveryRequests();

  const [invoice, setInvoice] = useState<CreateCryptoInvoiceResponse | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const extendInvoice = useExtendCryptoInvoice();

  const handleRetryExpired = (code: string) => {
    extendInvoice.mutate(
      { code },
      {
        onSuccess: (fresh) => {
          setInvoice(fresh);
          setSheetOpen(true);
          queryClient.invalidateQueries({ queryKey: getListMyPurchasesQueryKey() });
        },
      },
    );
  };

  const items = purchases ?? [];
  const deliveries = deliveryRequests ?? [];

  const isLoading = purchasesLoading || deliveryLoading;

  const handlePaid = () => {
    queryClient.invalidateQueries({ queryKey: getListMyPurchasesQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListMyDeliveryRequestsQueryKey() });
  };

  const hasContent = items.length > 0 || deliveries.length > 0;

  return (
    <div className="flex-1 flex flex-col px-4 pt-6">
      <h1 className="text-3xl font-display font-black tracking-tight text-primary mb-2">
        {t("purchases.title")}
      </h1>
      <div className="mb-4">
        <BadgeStrip />
      </div>

      {isLoading ? (
        <p className="text-muted-foreground font-mono text-sm py-8 text-center">
          {t("admin.loading")}
        </p>
      ) : !hasContent ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center py-16 gap-4">
          <Package className="w-10 h-10 text-muted-foreground/40" />
          <p className="text-muted-foreground font-mono text-sm">{t("purchases.empty")}</p>
          <Link href="/catalog">
            <Button variant="outline">{t("purchases.browse")}</Button>
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-6 pb-4">
          {items.length > 0 && (
            <div className="flex flex-col gap-3">
              {items.map((p) => (
                <div
                  key={`${p.status}-${p.id}`}
                  className="rounded-2xl bg-card border border-border/50 p-4 space-y-3"
                >
                  <Link
                    href={`/product/${p.productId}`}
                    className="flex items-center gap-3 active:scale-[0.99] transition-transform"
                  >
                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <StatusBadge status={p.status} />
                        {p.network && (
                          <span className="text-[10px] font-mono uppercase text-muted-foreground">
                            {p.network}
                          </span>
                        )}
                      </div>
                      <p className="font-bold text-sm leading-tight truncate">{p.productTitle}</p>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        {Number(p.amount) === 0 ? (
                          <span className="font-mono font-bold text-emerald-500">
                            🎁 {t("catalog.freeDrop")}
                          </span>
                        ) : (
                          <span className="font-mono font-bold text-primary">
                            {formatPrice(p.amount)} {p.currency}
                          </span>
                        )}
                        <span>·</span>
                        <span>{new Date(p.createdAt).toLocaleDateString()}</span>
                      </div>
                    </div>
                    <ChevronRight className="w-5 h-5 text-muted-foreground/50 shrink-0" />
                  </Link>

                  {p.status === "awaiting" && toInvoice(p) && (
                    <Button
                      className="w-full h-11 rounded-xl font-bold"
                      onClick={() => {
                        setInvoice(toInvoice(p));
                        setSheetOpen(true);
                      }}
                    >
                      <Wallet className="w-4 h-4 mr-1.5" />
                      {t("purchases.resume")}
                    </Button>
                  )}

                  {p.status === "expired" && p.code && Number(p.amount) > 0 && (
                    <Button
                      variant="outline"
                      className="w-full h-11 rounded-xl font-bold"
                      disabled={extendInvoice.isPending}
                      onClick={() => handleRetryExpired(p.code!)}
                    >
                      <Wallet className="w-4 h-4 mr-1.5" />
                      {t("purchases.retry")}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}

          {deliveries.length > 0 && (
            <div className="flex flex-col gap-3">
              <h2 className="text-lg font-display font-bold tracking-tight flex items-center gap-2">
                <Truck className="w-5 h-5 text-primary" />
                {t("delivery.myTitle")}
              </h2>
              {deliveries.map((dr) => {
                const deliveryInvoice = toDeliveryInvoice(dr);
                return (
                  <div
                    key={`dr-${dr.id}`}
                    className="rounded-2xl bg-card border border-border/50 p-4 space-y-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <DeliveryStatusBadge status={dr.status} />
                        {dr.invoiceNetwork && dr.status === "ready" && (
                          <span className="text-[10px] font-mono uppercase text-muted-foreground">
                            {dr.invoiceNetwork}
                          </span>
                        )}
                      </div>
                      {dr.productTitle && (
                        <p className="font-bold text-sm leading-tight truncate">{dr.productTitle}</p>
                      )}
                      <p className="text-xs text-muted-foreground truncate">{dr.addressText}</p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(dr.createdAt).toLocaleDateString()}
                      </p>
                    </div>

                    {dr.status === "ready" && deliveryInvoice && (
                      <Button
                        className="w-full h-11 rounded-xl font-bold"
                        onClick={() => {
                          setInvoice(deliveryInvoice);
                          setSheetOpen(true);
                        }}
                      >
                        <Wallet className="w-4 h-4 mr-1.5" />
                        {t("purchases.resume")}
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <CryptoPaymentSheet
        invoice={invoice}
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onPaid={handlePaid}
      />
    </div>
  );
}
