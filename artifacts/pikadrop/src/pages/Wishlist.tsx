import React from "react";
import { Link } from "wouter";
import { Heart, MapPin } from "lucide-react";
import { useListProducts } from "@workspace/api-client-react";
import { useI18n } from "../lib/i18n";
import { useWishlist } from "../lib/wishlist";
import { formatPrice, storageUrl } from "../lib/utils";
import { Button } from "@/components/ui/button";

export default function Wishlist() {
  const { t } = useI18n();
  const wishlist = useWishlist();
  const { data: products } = useListProducts();

  const items = (products ?? []).filter((p) => wishlist.has(p.id));

  return (
    <div className="flex-1 flex flex-col px-4 pt-6">
      <h1 className="text-3xl font-display font-black tracking-tight text-primary mb-4">
        {t("wishlist.title")}
      </h1>

      {items.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-center py-16 gap-4">
          <Heart className="w-10 h-10 text-muted-foreground/40" />
          <p className="text-muted-foreground font-mono text-sm">{t("wishlist.empty")}</p>
          <Link href="/catalog">
            <Button variant="outline">{t("wishlist.browse")}</Button>
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 pb-4">
          {items.map((p) => {
            const finalPrice = p.price * (1 - (p.discountPercent ?? 0) / 100);
            const soldOut = p.quantityRemaining <= 0;
            return (
              <Link key={p.id} href={`/product/${p.id}`}>
                <div className="relative rounded-2xl overflow-hidden bg-card border border-border/50">
                  <div className="relative aspect-square bg-black/40">
                    <img
                      src={storageUrl(p.images[0] ?? "")}
                      alt={p.title}
                      className={`w-full h-full object-cover ${soldOut ? "grayscale opacity-50" : ""}`}
                    />
                    <button
                      onClick={(e) => {
                        e.preventDefault();
                        wishlist.toggle(p.id);
                      }}
                      className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/50 backdrop-blur-md flex items-center justify-center"
                    >
                      <Heart className="w-4 h-4 fill-primary text-primary" />
                    </button>
                    {soldOut && (
                      <div className="absolute inset-0 flex items-center justify-center">
                        <span className="text-xs font-black uppercase tracking-widest text-white bg-black/60 px-2 py-1 rounded">
                          {t("catalog.soldOut")}
                        </span>
                      </div>
                    )}
                  </div>
                  <div className="p-3 space-y-1">
                    <p className="font-bold text-sm leading-tight truncate">{p.title}</p>
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground truncate">
                      <MapPin className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        {p.districtName}, {p.cityName}
                      </span>
                    </div>
                    <span className="font-mono font-bold text-primary text-sm">
                      {formatPrice(finalPrice)} {p.currency}
                    </span>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
