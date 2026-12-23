"use client";

import { useState } from "react";
import { X, Share2, Printer } from "lucide-react";
import Image from "next/image";
import { formatCurrency } from "@/lib/utils";
import { getSaleReceiptWhatsAppUrl } from "@/lib/mobile/whatsapp";
import { buildStorefrontHomeUrl } from "@/lib/storefront/urls";
import { Button } from "@/components/ui/Button";
import { IconButton } from "@/components/ui/IconButton";

interface ReceiptModalProps {
  sale: any;
  isOpen: boolean;
  onClose: () => void;
}

export function ReceiptModal({ sale, isOpen, onClose }: ReceiptModalProps) {
  const [includeStoreLink, setIncludeStoreLink] = useState(true);

  if (!isOpen || !sale) return null;

  const saleRef = sale.id ? sale.id.slice(-6).toUpperCase() : "SALE";
  const dateStr = sale.saleDate
    ? new Date(sale.saleDate).toLocaleString()
    : new Date().toLocaleString();
  const amtPaid =
    sale.amountPaid !== undefined && sale.amountPaid !== null
      ? Number(sale.amountPaid)
      : Number(sale.totalAmount);
  const balDue =
    sale.balanceDue !== undefined && sale.balanceDue !== null
      ? Number(sale.balanceDue)
      : sale.status === "PARTIAL"
      ? Number(sale.totalAmount) - amtPaid
      : 0;

  // Opens manual click-to-chat via https://wa.me/ with normalized phone and optional storefront link
  const whatsappUrl = getSaleReceiptWhatsAppUrl({
    receiptNo: saleRef,
    customerName: sale.customer?.name || "Walk-in Customer",
    customerPhone: sale.customer?.phone,
    saleDate: sale.saleDate,
    items: (sale.saleItems || []).map((item: any) => ({
      name: item.product?.name || "Perfume Item",
      quantity: Number(item.quantity || 1),
      unitPrice: Number(item.unitPrice || 0),
    })),
    subtotal: Number(sale.subtotal || 0),
    discount: Number(sale.discount || 0),
    totalAmount: Number(sale.totalAmount || 0),
    amountPaid: amtPaid,
    balanceDue: balDue,
    paymentMethod: sale.paymentMethod || "CASH",
    includeStoreLink,
    storeUrl: buildStorefrontHomeUrl(),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#09090B]/70 backdrop-blur-xs animate-in fade-in duration-200 font-sans" role="dialog" aria-modal="true" aria-label="Customer Sales Receipt">
      <div className="bg-card text-foreground rounded-2xl max-w-md w-full overflow-hidden shadow-xl border border-border flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-4 bg-muted/30 flex items-center justify-between border-b border-border">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg border border-border p-1 flex items-center justify-center bg-[#141417]">
              <Image
                src="/logo/avencia-mark-light.png"
                alt="Logo"
                width={20}
                height={20}
                className="w-full h-full object-contain"
              />
            </div>
            <h3 className="font-semibold text-sm tracking-tight text-foreground">Customer Sales Receipt</h3>
          </div>
          <IconButton
            icon={X}
            size="sm"
            variant="ghost"
            onClick={onClose}
            aria-label="Close receipt"
          />
        </div>

        {/* Printable Receipt Body */}
        <div className="p-5 overflow-y-auto space-y-4 bg-card font-mono text-xs text-foreground border-b border-border">
          <div className="text-center space-y-1">
            <div className="w-32 h-9 mx-auto flex items-center justify-center mb-1 bg-white rounded-lg p-1.5 border border-border">
              <Image
                src="/logo/avencia-lockup-dark.png"
                alt="Avencia Perfumes Logo"
                width={120}
                height={34}
                className="h-full w-auto object-contain"
              />
            </div>
            <p className="text-[11px] text-muted-foreground font-sans font-medium">Receipt #{saleRef}</p>
            <p className="text-[10px] text-muted-foreground font-sans">{dateStr}</p>
          </div>

          <div className="border-t border-b border-border py-2 space-y-1 font-sans">
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">Customer:</span>{" "}
              {sale.customer?.name || "Walk-in Customer"}
            </p>
            {sale.customer?.phone && (
              <p className="text-muted-foreground text-[11px]">Phone: {sale.customer.phone}</p>
            )}
          </div>

          {/* Line Items */}
          <div className="space-y-2">
            {sale.saleItems?.map((item: any, idx: number) => (
              <div key={idx} className="flex justify-between items-start">
                <div>
                  <p className="font-medium text-foreground font-sans">{item.product?.name || "Perfume Item"}</p>
                  <p className="text-muted-foreground text-[11px]">
                    {item.quantity} × {formatCurrency(Number(item.unitPrice))}
                  </p>
                </div>
                <div className="font-semibold text-foreground font-sans tabular-nums">
                  {formatCurrency(Number(item.revenue))}
                </div>
              </div>
            ))}
          </div>

          {/* Calculations Summary */}
          <div className="border-t border-border pt-3 space-y-1 font-sans text-xs">
            <div className="flex justify-between text-muted-foreground">
              <span>Subtotal</span>
              <span className="tabular-nums">{formatCurrency(Number(sale.subtotal))}</span>
            </div>
            {Number(sale.discount) > 0 && (
              <div className="flex justify-between text-destructive">
                <span>Discount</span>
                <span className="tabular-nums">-{formatCurrency(Number(sale.discount))}</span>
              </div>
            )}
            <div className="flex justify-between text-sm font-bold text-foreground pt-1 border-t border-border">
              <span>Total Invoice Amount</span>
              <span className="tabular-nums">{formatCurrency(Number(sale.totalAmount))}</span>
            </div>
            {Number(sale.creditApplied || 0) > 0 && (
              <div className="flex justify-between text-xs text-emerald-700 font-medium pt-0.5">
                <span>Store Credit Applied</span>
                <span className="tabular-nums">-{formatCurrency(Number(sale.creditApplied))}</span>
              </div>
            )}
            {balDue > 0 ? (
              <>
                <div className="flex justify-between text-xs text-muted-foreground pt-0.5">
                  <span>{Number(sale.creditApplied || 0) > 0 ? "Cash/MoMo Paid" : "Amount Paid"}</span>
                  <span className="font-medium text-foreground tabular-nums">{formatCurrency(amtPaid)}</span>
                </div>
                <div className="flex justify-between text-xs font-semibold text-destructive pt-0.5 border-t border-dashed border-border">
                  <span>Balance Due</span>
                  <span className="tabular-nums">{formatCurrency(balDue)}</span>
                </div>
                <div className="flex justify-between text-[11px] pt-1 items-center">
                  <span className="text-muted-foreground">Status</span>
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase bg-amber-500/10 text-warning border border-warning/20">
                    Partial Credit
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between text-xs text-foreground font-medium pt-0.5">
                  <span>{Number(sale.creditApplied || 0) > 0 ? "Cash/MoMo Paid" : "Total Paid"}</span>
                  <span className="tabular-nums">{formatCurrency(amtPaid)}</span>
                </div>
                <div className="flex justify-between text-[11px] pt-1 items-center">
                  <span className="text-muted-foreground">Status</span>
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase bg-emerald-500/10 text-success border border-success/20">
                    Completed
                  </span>
                </div>
              </>
            )}
            <div className="flex justify-between text-[11px] text-muted-foreground pt-1">
              <span>Payment Method</span>
              <span className="font-medium text-foreground">{sale.paymentMethod || "CASH"}</span>
            </div>
          </div>
        </div>

        {/* Action Buttons & Optional Storefront Link Toggle */}
        <div className="p-3 bg-muted/20 border-t border-border space-y-2.5">
          <label className="flex items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground cursor-pointer select-none">
            <span>Include online store link in WhatsApp receipt</span>
            <input
              type="checkbox"
              checked={includeStoreLink}
              onChange={(e) => setIncludeStoreLink(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-border accent-primary"
            />
          </label>
          <div className="flex items-center justify-between gap-3">
            <Button
              size="md"
              variant="outline"
              onClick={() => window.print()}
              className="flex-1"
            >
              <Printer className="w-4 h-4 mr-1.5" />
              Print Receipt
            </Button>
            <Button
              size="md"
              variant="primary"
              className="flex-1 bg-emerald-600 hover:bg-emerald-700 text-white border-transparent"
              onClick={() => window.open(whatsappUrl, "_blank", "noopener,noreferrer")}
            >
              <Share2 className="w-4 h-4 mr-1.5" />
              WhatsApp
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
