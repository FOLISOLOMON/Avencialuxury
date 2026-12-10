"use client";

import React, { useMemo, useState } from "react";
import { Sheet } from "@/components/ui/Sheet";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { Button } from "@/components/ui/Button";
import { addPendingCustomer, getCachedCustomers, putCachedCustomer } from "@/lib/mobile/db";
import { MobileCustomer } from "@/lib/mobile/types";
import { useToast } from "@/components/ui/ToastProvider";
import { formatGhanaPhoneNumber } from "@/lib/utils";
import { findActiveCustomerByNormalizedPhone } from "@/lib/services/customer-dedupe-core";
import { AlertTriangle, UserCheck } from "lucide-react";

interface InlineCustomerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCustomerCreated: (customer: MobileCustomer) => void;
  existingCustomers?: MobileCustomer[];
}

function toMobileCustomer(raw: any): MobileCustomer {
  return {
    id: raw.id,
    name: raw.name,
    phone: raw.phone ?? undefined,
    email: raw.email ?? undefined,
    notes: raw.notes ?? undefined,
    totalDebt: Number(raw.totalDebt ?? 0),
    totalSpent: Number(raw.totalSpent ?? 0),
  };
}

export function InlineCustomerModal({
  isOpen,
  onClose,
  onCustomerCreated,
  existingCustomers = [],
}: InlineCustomerModalProps) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [serverDuplicateMatch, setServerDuplicateMatch] = useState<MobileCustomer | null>(null);

  const localDuplicateMatch = useMemo(() => {
    if (!phone.trim() || existingCustomers.length === 0) return null;
    return findActiveCustomerByNormalizedPhone(
      existingCustomers,
      phone,
      formatGhanaPhoneNumber
    );
  }, [existingCustomers, phone]);

  const activeDuplicateMatch = serverDuplicateMatch || localDuplicateMatch;

  const resetAndClose = () => {
    setName("");
    setPhone("");
    setNotes("");
    setServerDuplicateMatch(null);
    onClose();
  };

  const handleUseExisting = () => {
    if (!activeDuplicateMatch) return;
    onCustomerCreated(activeDuplicateMatch);
    toast.success(`${activeDuplicateMatch.name} selected`, "Existing Customer Selected");
    resetAndClose();
  };
  
    const handleSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!name.trim()) {
        toast.error("Please enter customer name", "Name required");
        return;
      }
  
      if (!phone.trim()) {
        toast.error("Please enter a valid phone number", "Phone required");
        return;
      }

      if (activeDuplicateMatch) {
        return;
      }

      setSaving(true);
      const offlineId = "cust_off_" + Date.now() + "_" + Math.random().toString(36).substring(2, 7);

      try {
        const cachedCustomers = await getCachedCustomers();
        const combinedPool = [...existingCustomers, ...cachedCustomers];
        const existingLocal = findActiveCustomerByNormalizedPhone(
          combinedPool,
          phone,
          formatGhanaPhoneNumber
        );
        if (existingLocal) {
          setServerDuplicateMatch(existingLocal);
          return;
        }

        if (navigator.onLine) {
          // Online: Save directly to shared backend
          const res = await fetch("/api/customers", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              name: name.trim(),
              phone: phone.trim(),
              notes: notes.trim() || undefined,
            }),
          });

          const json = await res.json();
          if (res.status === 409 && json.code === "DUPLICATE_CUSTOMER_PHONE" && json.existingCustomer) {
            const matched = toMobileCustomer(json.existingCustomer);
            await putCachedCustomer(matched);
            setServerDuplicateMatch(matched);
            return;
          }

          if (json.success && json.data) {
            const newCust = toMobileCustomer(json.data);

            // Cache locally in IndexedDB
            await putCachedCustomer(newCust);

            toast.success(`${newCust.name} saved and selected`, "Customer Added");

            onCustomerCreated(newCust);
            resetAndClose();
            return;
          } else if (res.status >= 400 && res.status < 500) {
            toast.error(json.error || "Failed to create customer", "Validation Error");
            return;
          } else {
            throw new Error(json.error || "Failed to create customer");
          }
        } else {
          // Offline: Save to pending queue + IndexedDB local cache
          const offlineCust: MobileCustomer = {
            id: offlineId,
            name: name.trim(),
            phone: phone.trim(),
            notes: notes.trim() || undefined,
            totalDebt: 0,
            totalSpent: 0,
          };

          await addPendingCustomer({
            offlineId,
            name: name.trim(),
            phone: phone.trim(),
            notes: notes.trim() || undefined,
          });

          await putCachedCustomer(offlineCust);

          toast.warning(`${offlineCust.name} saved locally. Will sync when online.`, "Customer Saved Offline");

          onCustomerCreated(offlineCust);
          resetAndClose();
        }
      } catch (err: any) {
        console.error("Failed to add customer:", err);
        // Fallback to offline store on network fail
        const fallbackCust: MobileCustomer = {
          id: offlineId,
          name: name.trim(),
          phone: phone.trim(),
          notes: notes.trim() || undefined,
          totalDebt: 0,
          totalSpent: 0,
        };
  
        await addPendingCustomer({
          offlineId,
          name: name.trim(),
          phone: phone.trim(),
          notes: notes.trim() || undefined,
        });
  
        await putCachedCustomer(fallbackCust);
  
        toast.warning("Network issue. Customer queued for auto-sync.", "Saved Locally");

      onCustomerCreated(fallbackCust);
      setName("");
      setPhone("");
      setNotes("");
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={resetAndClose}
      title="Add New Customer"
      description="Create customer profile during checkout"
    >
      <form onSubmit={handleSubmit} className="space-y-4 pt-1">
        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">
            Customer Name <span className="text-destructive">*</span>
          </label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Abena Mensah"
            autoFocus
            required
            className="text-base"
          />
        </div>

        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">
            Phone Number <span className="text-destructive">*</span>
          </label>
          <Input
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setServerDuplicateMatch(null);
            }}
            placeholder="e.g. 0244123456"
            type="tel"
            required
            className="text-base"
          />
        </div>

        {activeDuplicateMatch && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0 mt-0.5" />
              <div className="text-xs">
                <p className="font-semibold text-foreground">
                  Existing customer with this phone number
                </p>
                <p className="text-muted-foreground mt-0.5">
                  <span className="font-medium text-foreground">{activeDuplicateMatch.name}</span>
                  {activeDuplicateMatch.phone ? ` • ${activeDuplicateMatch.phone}` : ""}
                </p>
              </div>
            </div>
            <div className="flex gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="flex-1"
                onClick={resetAndClose}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="flex-1"
                onClick={handleUseExisting}
              >
                <UserCheck className="h-3.5 w-3.5 mr-1.5" />
                Use Existing Customer
              </Button>
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-foreground mb-1">
            Notes / Preference (Optional)
          </label>
          <Textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Prefers sweet vanilla scents, Instagram client"
            rows={2}
          />
        </div>

        <div className="pt-2 flex gap-3">
          <Button
            type="button"
            variant="outline"
            size="md"
            className="flex-1"
            onClick={resetAndClose}
            disabled={saving}
          >
            Cancel
          </Button>

          <Button
            type="submit"
            variant="primary"
            size="md"
            className="flex-1"
            isLoading={saving}
            disabled={Boolean(activeDuplicateMatch)}
          >
            Save & Select
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
