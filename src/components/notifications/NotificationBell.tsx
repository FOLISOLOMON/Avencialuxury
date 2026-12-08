"use client";

import { useState, useEffect } from "react";
import { Bell } from "lucide-react";
import { NotificationCenter } from "./NotificationCenter";

export function NotificationBell() {
  const [unreadCount, setUnreadCount] = useState(0);
  const [isCenterOpen, setIsCenterOpen] = useState(false);

  const fetchUnreadCount = async () => {
    try {
      const res = await fetch("/api/notifications/unread-count");
      const json = await res.json();
      if (json.success) {
        setUnreadCount(json.count);
      }
    } catch (e) {
      console.error("Failed to fetch unread count", e);
    }
  };

  useEffect(() => {
    fetchUnreadCount();

    const interval = setInterval(fetchUnreadCount, 30000);

    const handleCreated = () => fetchUnreadCount();
    window.addEventListener("avencia:notification-created", handleCreated);

    return () => {
      clearInterval(interval);
      window.removeEventListener("avencia:notification-created", handleCreated);
    };
  }, []);

  return (
    <>
      <button
        onClick={() => setIsCenterOpen(!isCenterOpen)}
        className="relative w-9 h-9 rounded-full bg-[#2F131E] hover:bg-[#5A2A3D] text-[#F3EBDD] border border-[#F3EBDD]/10 flex items-center justify-center transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B69A65]"
        title="Notifications"
        aria-label={`Notifications ${unreadCount > 0 ? `(${unreadCount} unread)` : ""}`}
      >
        <Bell className="w-4 h-4 text-[#F3EBDD]" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex items-center justify-center min-w-4 h-4 px-1 text-[9px] font-extrabold text-[#2F131E] bg-[#B69A65] rounded-full border-2 border-[#451E2D] animate-in zoom-in-50 duration-150">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      <NotificationCenter
        isOpen={isCenterOpen}
        onClose={() => setIsCenterOpen(false)}
        onUnreadCountChange={setUnreadCount}
      />
    </>
  );
}
