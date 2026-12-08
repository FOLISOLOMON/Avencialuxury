"use client";

import React, { useState, useEffect, useRef } from "react";
import { X, DollarSign, CreditCard, Banknote, Smartphone, CheckCircle2, Loader2, AlertCircle, MessageCircle, CloudOff } from "lucide-react";
import { Sheet } from "@/components/ui/Sheet";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/ToastProvider";
import { MobileCustomer } from "@/lib/mobile/types";
import { putCachedCustomer } from "@/lib/mobile/db";
import { syncManager } from "@/lib/mobile/sync";
import { getPaymentReceiptWhatsAppUrl } from "@/lib/mobile/whatsapp";
import { useOnlineStatus } from "@/lib/mobile/hooks";
import {
  createDraftIdempotencyKey,
  buildServerConfirmedDebtReceipt,
} from "@/lib/mobile/draft-idempotency";

interface RecordPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  customer: MobileCustomer | null;
  onPaymentRecorded: () => void;
}

export function RecordPaymentModal({
  isOpen,
  onClose,
  customer,
  onPaymentRecorded,
}: RecordPaymentModalProps) {
  const toast = useToast();
  const isOnline = useOnlineStatus();
  const [amount, setAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<string>("CASH");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [successData, setSuccessData] = useState<{
    amount: number;
    remaining: number;
    paymentMethod: string;
  } | null>(null);

  // Draft-scoped idempotency key persisted across retries of the same payment
  const [draftIdempotencyKey, setDraftIdempotencyKey] = useState<string>(() =>
    createDraftIdempotencyKey("debt")
  );
  const inFlightRef = useRef<boolean>(false);

  // Rotate draft key only when switching to a different customer
  useEffect(() => {
    if (customer?.id) {
      setDraftIdempotencyKey(createDraftIdempotencyKey("debt"));
      inFlightRef.current = false;
    }
  }, [customer?.id]);

  if (!customer) return null;

  const currentDebt = customer.totalDebt || 0;

  const handleQuickAmount = (val: number) => {
    setAmount(val.toString());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (inFlightRef.current || submitting) {
      return;
    }

    if (currentDebt <= 0) {
      toast.info(`${customer.name} has no outstanding debt to settle.`, "Account Cleared");
      return;
    }

    const parsedAmount = parseFloat(amount);

    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      toast.error("Please enter a valid payment amount greater than zero", "Invalid amount");
      return;
    }

    if (parsedAmount > currentDebt) {
      toast.error(
        `Payment amount (GH₵${parsedAmount.toFixed(2)}) cannot exceed the outstanding debt of GH₵${currentDebt.toFixed(2)}`,
        "Exceeds Outstanding Debt"
      );
      return;
    }

    if (!navigator.onLine) {
      toast.error(
        "Internet connection required. Debt payments must reach the Avencia server to confirm allocation. Your payment draft is preserved—tap Confirm Payment again once connected.",
        "Offline — Server Confirmation Required"
      );
      return;
    }

    inFlightRef.current = true;
    setSubmitting(true);
    const activeIdempotencyKey = draftIdempotencyKey;

    try {
      // Online-Authoritative: call /api/debt reusing the draft-scoped idempotencyKey
      const res = await fetch("/api/debt", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Idempotency-Key": activeIdempotencyKey,
        },
        body: JSON.stringify({
          customerId: customer.id,
          amount: parsedAmount,
          paymentMethod,
          notes: notes.trim() || undefined,
          idempotencyKey: activeIdempotencyKey,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || "Server rejected payment");
      }

      const confirmed = buildServerConfirmedDebtReceipt({
        serverData: json.data,
        previousCustomerDebt: currentDebt,
        fallbackPaymentMethod: paymentMethod,
      });

      await putCachedCustomer({
        ...customer,
        totalDebt: confirmed.remaining,
      });

      toast.success(
        `Recorded GH₵${confirmed.amount.toFixed(2)} payment for ${customer.name}. New balance: GH₵${confirmed.remaining.toFixed(2)}`,
        "Payment Recorded"
      );

      syncManager.refreshCacheFromServer();
      onPaymentRecorded();
      setSuccessData({
        amount: confirmed.amount,
        remaining: confirmed.remaining,
        paymentMethod: confirmed.paymentMethod,
      });
      // Rotate draft key only after confirmed completion
      setDraftIdempotencyKey(createDraftIdempotencyKey("debt"));
    } catch (err: any) {
      // Retain draftIdempotencyKey so retrying after a timeout or uncertain response is idempotent
      toast.error(
        err.message || "Failed to record payment. Your draft is preserved—check connection and tap Confirm Payment to retry safely.",
        "Payment Not Confirmed"
      );
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    setSuccessData(null);
    setAmount("");
    setNotes("");
    setPaymentMethod("CASH");
    inFlightRef.current = false;
    setDraftIdempotencyKey(createDraftIdempotencyKey("debt"));
    onClose();
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={handleClose}
      title={successData ? "Payment Complete" : "Record Debt Payment"}
      description={successData ? undefined : `Add payment received from ${customer.name}`}
    >
      {successData ? (
        <div className="py-6 px-2 text-center space-y-4">
          <div className="w-14 h-14 rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground">Payment Recorded!</h3>
            <p className="text-xs text-muted-foreground mt-1">
              Received GH₵{successData.amount.toFixed(2)} from {customer.name}
            </p>
          </div>

          <div className="p-3.5 rounded-xl bg-card border border-border text-left space-y-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Amount Paid:</span>
              <span className="font-bold text-emerald-500">GH₵{successData.amount.toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Remaining Debt:</span>
              <span className="font-bold text-foreground">GH₵{successData.remaining.toFixed(2)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Payment Method:</span>
              <span className="font-semibold text-foreground">{successData.paymentMethod || paymentMethod}</span>
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <a
              href={getPaymentReceiptWhatsAppUrl({
                customerName: customer.name,
                customerPhone: customer.phone,
                amountPaid: successData.amount,
                remainingDebt: successData.remaining,
                paymentMethod: successData.paymentMethod || paymentMethod,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full h-11 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-2 active:scale-95 transition-all shadow-sm"
            >
              <MessageCircle className="w-4 h-4" />
              Send Receipt on WhatsApp
            </a>

            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={handleClose}
              className="w-full"
            >
              Done
            </Button>
          </div>
        </div>
      ) : currentDebt <= 0 ? (
        <div className="py-8 px-4 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground">No Outstanding Debt</h3>
            <p className="text-xs text-muted-foreground mt-1 max-w-xs mx-auto">
              {customer.name} has settled all purchases and does not owe any balance.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={handleClose}
            className="w-full mt-3"
          >
            Close
          </Button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          {!isOnline && (
            <div className="p-3 rounded-2xl bg-[#B69A65]/15 border border-[#B69A65]/30 text-[#7A6234] dark:text-[#D8C49B] text-xs flex items-start gap-2">
              <CloudOff className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold text-foreground">No Internet Connection — Draft Preserved</p>
                <p className="text-[11px] text-muted-foreground">
                  Debt payments must reach the server to confirm balance allocation. Your payment draft and idempotency key are retained—tap Confirm Payment once online.
                </p>
              </div>
            </div>
          )}
          {/* Outstanding Debt Info Box */}
          <div className="p-3.5 rounded-xl bg-destructive/10 border border-destructive/20 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-destructive block">
                Current Outstanding Debt
              </span>
              <span className="text-xl font-black text-destructive">
                GH₵{currentDebt.toFixed(2)}
              </span>
            </div>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => handleQuickAmount(currentDebt)}
            >
              Pay Full Debt
            </Button>
          </div>

          {/* Amount Input */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">
              Amount Received (GH₵) <span className="text-destructive">*</span>
            </label>
            <Input
              type="number"
              step="any"
              min="0.01"
              max={currentDebt}
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className="text-lg font-bold h-12"
              autoFocus
            />

            {/* Quick preset chips (capped to current debt) */}
            <div className="flex gap-1.5 pt-1 overflow-x-auto no-scrollbar">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => handleQuickAmount(currentDebt)}
                className="whitespace-nowrap"
              >
                Pay Full (GH₵{currentDebt.toFixed(2)})
              </Button>
              {[50, 100, 200, 500]
                .filter((preset) => preset < currentDebt)
                .map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => handleQuickAmount(preset)}
                    className="whitespace-nowrap"
                  >
                    GH₵{preset}
                  </Button>
                ))}
            </div>
          </div>

        {/* Payment Method Selector */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">Payment Method</label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: "CASH", label: "Cash", icon: Banknote },
              { id: "MOBILE_MONEY", label: "MoMo", icon: Smartphone },
              { id: "BANK_TRANSFER", label: "Bank", icon: CreditCard },
            ].map((m) => {
              const Icon = m.icon;
              const isSelected = paymentMethod === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setPaymentMethod(m.id)}
                  className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 transition-all active:scale-95 text-xs font-semibold ${
                    isSelected
                      ? "bg-primary text-primary-foreground border-primary shadow-xs"
                      : "bg-card border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Notes */}
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-foreground">Notes (Optional)</label>
          <Input
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Paid via MTN MoMo to Kwesi"
            className="text-xs h-10"
          />
        </div>

        {/* Submit Actions */}
        <div className="flex gap-3 pt-2">
          <Button
            type="button"
            variant="outline"
            size="md"
            onClick={handleClose}
            className="flex-1"
            disabled={submitting}
          >
            Cancel
          </Button>

          <Button
            type="submit"
            variant="primary"
            size="md"
            className="flex-1"
            isLoading={submitting}
            disabled={!amount}
          >
            Confirm Payment
          </Button>
        </div>
      </form>
      )}
    </Sheet>
  );
}
