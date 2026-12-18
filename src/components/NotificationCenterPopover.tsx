import React, { useEffect, useState } from 'react';
import { Bell, CheckCheck, Settings2, X } from 'lucide-react';
import { apiFetch } from '../api';
import type { NotificationItem, NotificationPreferences } from '../types';

interface NotificationCenterPopoverProps {
  authenticated: boolean;
  onNavigateUrl?: (url: string) => void;
}

const ALL_CATEGORIES: Array<'learning' | 'assessment' | 'mentor' | 'interview' | 'roadmap' | 'placement'> = [
  'learning',
  'assessment',
  'mentor',
  'interview',
  'roadmap',
  'placement',
];

export const NotificationCenterPopover: React.FC<NotificationCenterPopoverProps> = ({
  authenticated,
  onNavigateUrl,
}) => {
  const [open, setOpen] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [prefs, setPrefs] = useState<NotificationPreferences>({
    inAppEnabled: true,
    emailEnabled: false,
    mutedCategories: [],
  });
  const [busy, setBusy] = useState(false);

  const loadNotifications = async () => {
    if (!authenticated) return;
    try {
      const res = await apiFetch<{ notifications: NotificationItem[]; unreadCount: number }>(
        '/notifications'
      );
      setItems(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      // ignore background fetch error
    }
  };

  const loadPreferences = async () => {
    if (!authenticated) return;
    try {
      const res = await apiFetch<{ preferences: NotificationPreferences }>('/notifications/preferences');
      setPrefs(res.preferences);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (!authenticated) {
      setItems([]);
      setUnreadCount(0);
      setOpen(false);
      return;
    }
    void loadNotifications();
  }, [authenticated]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (open && authenticated) {
      void loadNotifications();
      void loadPreferences();
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!authenticated) return null;

  const markOneRead = async (id: string) => {
    try {
      await apiFetch(`/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, is_read: true } : it)));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // ignore
    }
  };

  const markAllRead = async () => {
    setBusy(true);
    try {
      await apiFetch('/notifications/read-all', { method: 'POST' });
      setItems((prev) => prev.map((it) => ({ ...it, is_read: true })));
      setUnreadCount(0);
    } finally {
      setBusy(false);
    }
  };

  const savePrefs = async (next: NotificationPreferences) => {
    setPrefs(next);
    try {
      await apiFetch('/notifications/preferences', {
        method: 'PUT',
        body: JSON.stringify(next),
      });
    } catch {
      // ignore
    }
  };

  const toggleMuteCategory = (cat: (typeof ALL_CATEGORIES)[number]) => {
    const muted = prefs.mutedCategories.includes(cat)
      ? prefs.mutedCategories.filter((c) => c !== cat)
      : [...prefs.mutedCategories, cat];
    void savePrefs({ ...prefs, mutedCategories: muted });
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Notifications (${unreadCount} unread)`}
        aria-expanded={open}
        className="relative inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-50 transition-colors shrink-0"
      >
        <Bell className="h-4 w-4 text-slate-700" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-blue-700 px-1 font-mono text-[10px] font-bold text-white tabular-nums">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notification Center"
          className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 bg-white shadow-xl z-50 overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div>
              <div className="font-display text-sm font-bold text-slate-900">Notifications</div>
              <div className="text-[11px] text-slate-500">
                {unreadCount} unread · {items.length} recent
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={markAllRead}
                  className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-50"
                >
                  <CheckCheck className="h-3.5 w-3.5" />
                  Mark all
                </button>
              )}
              <button
                type="button"
                aria-label="Notification preferences"
                onClick={() => setShowPrefs((p) => !p)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <Settings2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                aria-label="Close notifications"
                onClick={() => setOpen(false)}
                className="rounded p-1 text-slate-400 hover:text-slate-900"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {showPrefs ? (
            <div className="p-4 space-y-3 text-xs bg-slate-50/50">
              <div className="font-semibold text-slate-900">Delivery Channels</div>
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-slate-700">In-App Notifications</span>
                <input
                  type="checkbox"
                  checked={prefs.inAppEnabled}
                  onChange={(e) => void savePrefs({ ...prefs, inAppEnabled: e.target.checked })}
                  className="h-4 w-4 accent-blue-700"
                />
              </label>
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-slate-700">Email Digest Queue</span>
                <input
                  type="checkbox"
                  checked={prefs.emailEnabled}
                  onChange={(e) => void savePrefs({ ...prefs, emailEnabled: e.target.checked })}
                  className="h-4 w-4 accent-blue-700"
                />
              </label>
              <div className="pt-2 border-t border-slate-200">
                <div className="font-semibold text-slate-900 mb-2">Muted Categories</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {ALL_CATEGORIES.map((cat) => {
                    const muted = prefs.mutedCategories.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => toggleMuteCategory(cat)}
                        className={`rounded border px-2 py-1 text-left capitalize text-[11px] ${
                          muted
                            ? 'border-slate-300 bg-slate-200 text-slate-600 line-through'
                            : 'border-slate-200 bg-white text-slate-800'
                        }`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
              {items.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-500">
                  No notifications yet. Completed reports, mentor notes, and coding alerts will appear here.
                </div>
              ) : (
                items.map((n) => (
                  <div
                    key={n.id}
                    className={`px-4 py-3 text-xs transition-colors ${
                      !n.is_read ? 'bg-blue-50/50' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-slate-900">{n.title}</span>
                      <span className="font-mono text-[10px] uppercase text-slate-500 shrink-0">
                        {n.category}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-slate-600 leading-relaxed">{n.body}</p>
                    <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500">
                      <span>{new Date(n.created_at).toLocaleString()}</span>
                      <div className="flex items-center gap-3">
                        {n.action_url && onNavigateUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              onNavigateUrl(n.action_url);
                            }}
                            className="font-medium text-blue-700 hover:underline"
                          >
                            Open
                          </button>
                        )}
                        {!n.is_read && (
                          <button
                            type="button"
                            onClick={() => void markOneRead(n.id)}
                            className="font-medium text-slate-700 hover:text-blue-700"
                          >
                            Mark read
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
