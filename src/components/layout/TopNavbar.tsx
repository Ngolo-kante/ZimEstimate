'use client';

import { initialsFor } from '@/lib/initials';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useRef, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import {
  Bell,
  CaretDown,
  CaretRight,
  List,
  X,
  User,
  Gear,
  SignOut,
  Storefront,
  Briefcase,
  ChartLineUp,
  ChatCircleText,
  Folders,
  Gauge,
} from '@phosphor-icons/react';
import { useAuth } from '@/components/providers/AuthProvider';

import { MobileStartButton } from '@/components/projects/StartOptions';
import { exploreNavItems, type NavItem } from './navigation';

const navItems: NavItem[] = [
  { label: 'Home', href: '/home' },
  { label: 'Budget Estimator', href: '/quick-budget' },
  { label: 'My projects', href: '/projects', activePrefix: '/projects' },
  { label: 'Quick Projects', href: '/quick-projects' },
  { label: 'Market Insights', href: '/market-insights' },
  { label: 'Templates', href: '/templates' },
  { label: 'Marketplace', href: '/marketplace' },
  // Sits beside Marketplace: both are directories of businesses, one of
  // materials and one of the people who fit them.
  { label: 'Contractors Directory', href: '/contractors' },
];

const primaryNavItems = navItems.slice(0, 4);
type NavNotification = { id: string; title: string; time: string; unread: boolean; href: string | null };

async function fetchNavNotifications(userId: string): Promise<NavNotification[]> {
  const { data } = await supabase
    .from('project_notifications')
    .select('id, title, is_read, created_at, project_id, quick_boq_id')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(8);
  const rows = (data ?? []) as { id: string; title: string; is_read: boolean; created_at: string; project_id: string | null; quick_boq_id: string | null }[];
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    time: timeAgo(row.created_at),
    unread: !row.is_read,
    href: row.project_id ? `/projects/${row.project_id}` : row.quick_boq_id ? `/projects/quick/${row.quick_boq_id}` : null,
  }));
}

function timeAgo(timestamp: string): string {
  const seconds = Math.floor((Date.now() - new Date(timestamp).getTime()) / 1000);
  if (!Number.isFinite(seconds)) return '';
  if (seconds < 60) return 'Just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return days < 7 ? `${days} d ago` : new Date(timestamp).toLocaleDateString();
}

export default function TopNavbar({ showMobileStart = false }: { showMobileStart?: boolean }) {
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [exploreMenuOpen, setExploreMenuOpen] = useState(false);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const exploreMenuRef = useRef<HTMLDivElement>(null);
  const { user, profile, signOut, isAuthenticated } = useAuth();
  const isAdmin = profile?.user_type === 'admin' || profile?.tier === 'admin';

  const isActive = (item: NavItem) => {
    return pathname.startsWith(item.activePrefix ?? item.href);
  };

  /* Notification State */
  const [notificationMenuOpen, setNotificationMenuOpen] = useState(false);
  const notificationMenuRef = useRef<HTMLDivElement>(null);

  // The signed-in person's latest project notifications: invites, people
  // joining, usage logged, stock running low, price updates. Refreshed when
  // the menu opens and every minute while the tab is visible.
  const router = useRouter();
  const userId = user?.id ?? null;
  const [loadedNotifications, setNotifications] = useState<NavNotification[]>([]);
  // Signed out shows nothing, without a state reset on sign-out.
  const notifications = userId ? loadedNotifications : [];
  const hasUnread = notifications.some((note) => note.unread);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const refresh = async () => {
      const list = await fetchNavNotifications(userId);
      if (!cancelled) setNotifications(list);
    };
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 60_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [userId]);

  const loadNotifications = async () => {
    if (userId) setNotifications(await fetchNavNotifications(userId));
  };

  const markAllRead = async () => {
    if (!userId) return;
    setNotifications((current) => current.map((note) => ({ ...note, unread: false })));
    await supabase.from('project_notifications').update({ is_read: true } as never).eq('user_id', userId).eq('is_read', false);
  };

  const openNotification = async (note: { id: string; href: string | null; unread: boolean }) => {
    setNotificationMenuOpen(false);
    if (note.unread) {
      setNotifications((current) => current.map((n) => (n.id === note.id ? { ...n, unread: false } : n)));
      await supabase.from('project_notifications').update({ is_read: true } as never).eq('id', note.id);
    }
    router.push(note.href ?? '/notifications');
  };

  /* Close menus when clicking outside */
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      // Profile menu
      if (profileMenuRef.current && !profileMenuRef.current.contains(event.target as Node)) {
        setProfileMenuOpen(false);
      }
      // Notification menu
      if (notificationMenuRef.current && !notificationMenuRef.current.contains(event.target as Node)) {
        setNotificationMenuOpen(false);
      }
      if (exploreMenuRef.current && !exploreMenuRef.current.contains(event.target as Node)) {
        setExploreMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        const profileMenu = profileMenuRef.current;
        if (profileMenu?.querySelector('#profile-menu')?.contains(document.activeElement)) {
          profileMenu.querySelector<HTMLButtonElement>('.user-btn')?.focus();
        }
        setProfileMenuOpen(false);
        setNotificationMenuOpen(false);
        setMobileMenuOpen(false);
        setExploreMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const displayName = profile?.full_name || user?.email?.split('@')[0] || 'Account';
  const initials = initialsFor(profile?.full_name || user?.email);
  const tierLabel = isAdmin ? 'Administrator' : profile?.tier === 'pro' ? 'Pro plan' : 'Free plan';

  const handleSignOut = async () => {
    await signOut();
    setProfileMenuOpen(false);
  };

  return (
    <header className="top-navbar">
      <div className="navbar-container">
        {/* Logo - PropTech Trend Concept */}
        <Link href="/home" className="logo zim-navbar-logo">
          <div className="logo-icon">
            <Image
              src="/logo.png"
              alt="ZimEstimate"
              width={353}
              height={314}
              style={{ width: '36px', height: 'auto' }}
            />
          </div>
          <span className="logo-text">ZimEstimate</span>
        </Link>

        {/* Desktop Navigation */}
        <nav className="desktop-nav" aria-label="Main navigation">
          {primaryNavItems
            .filter((item) => !item.adminOnly || isAdmin)
            .map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item) ? 'page' : undefined}
              className={`nav-link ${isActive(item) ? 'active' : ''}`}
            >
              <span className="nav-label">{item.label}</span>
              {item.hasDropdown && <CaretDown size={14} weight="bold" className="dropdown-icon" />}
            </Link>
          ))}
          <div className="nav-menu-container" ref={exploreMenuRef}>
            <button
              className={`nav-link nav-menu-trigger ${exploreNavItems.some(isActive) ? 'active' : ''}`}
              onClick={() => {
                setExploreMenuOpen(!exploreMenuOpen);
                setProfileMenuOpen(false);
                setNotificationMenuOpen(false);
              }}
              aria-expanded={exploreMenuOpen}
              aria-controls="explore-menu"
            >
              Explore
              <CaretDown size={14} weight="bold" aria-hidden="true" />
            </button>
            {exploreMenuOpen && (
              <div className="nav-dropdown" id="explore-menu">
                <span className="nav-dropdown-label">Discover ZimEstimate</span>
                {exploreNavItems.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={isActive(item) ? 'page' : undefined}
                    className={`nav-dropdown-link ${isActive(item) ? 'active' : ''}`}
                    onClick={() => setExploreMenuOpen(false)}
                  >
                    <strong>{item.label}</strong>
                    <small>{item.description}</small>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </nav>

        {/* Right Section */}
        <div className="navbar-right">
          {showMobileStart && <MobileStartButton />}
          {isAdmin && (
            <Link
              href="/admin"
              className={`admin-panel-link ${pathname.startsWith('/admin') ? 'active' : ''}`}
              aria-label="Open administrator panel"
            >
              <Gauge size={18} weight="duotone" aria-hidden="true" />
              <span>Admin Panel</span>
            </Link>
          )}

          {/* Notification Menu */}
          <div className="menu-container" ref={notificationMenuRef}>
            <button
              className={`icon-btn notification-btn ${notificationMenuOpen ? 'active' : ''}`}
              onClick={() => {
                if (!notificationMenuOpen) void loadNotifications();
                setNotificationMenuOpen(!notificationMenuOpen);
                setProfileMenuOpen(false);
                setExploreMenuOpen(false);
              }}
              aria-label="Notifications"
              aria-expanded={notificationMenuOpen}
              aria-controls="notification-menu"
            >
              <Bell size={20} weight={notificationMenuOpen ? 'fill' : 'regular'} />
              {hasUnread && <span className="notification-dot" />}
            </button>

            {notificationMenuOpen && (
              <div className="dropdown-menu notification-dropdown" id="notification-menu">
                <div className="dropdown-header">
                  <h3>Notifications</h3>
                  {hasUnread && (
                    <button type="button" onClick={() => void markAllRead()} className="text-xs text-[var(--color-navbar-link)] font-medium hover:text-[var(--color-navbar-link-hover)]">Mark all read</button>
                  )}
                </div>
                <div className="notification-list">
                  {notifications.length === 0 && (
                    <div className="notification-empty">
                      <Bell size={20} weight="duotone" aria-hidden="true" />
                      <p>You&apos;re all caught up.</p>
                    </div>
                  )}
                  {notifications.map(note => (
                    <div
                      key={note.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => void openNotification(note)}
                      onKeyDown={(e) => { if (e.key === 'Enter') void openNotification(note); }}
                      className={`notification-item ${note.unread ? 'unread' : ''}`}
                    >
                      <div className="notification-icon">
                        <Bell size={14} weight="fill" />
                      </div>
                      <div className="notification-content">
                        <p className="notification-title">{note.title}</p>
                        <span className="notification-time">{note.time}</span>
                      </div>
                      {note.unread && <div className="unread-dot"></div>}
                    </div>
                  ))}
                </div>
                <div className="dropdown-footer">
                  <Link href="/notifications" className="view-all-link">View all activity</Link>
                </div>
              </div>
            )}
          </div>

          {/* Profile Menu */}
          <div className="menu-container" ref={profileMenuRef}>
            <button
              className={`user-btn ${profileMenuOpen ? 'active' : ''}`}
              onClick={() => {
                setProfileMenuOpen(!profileMenuOpen);
                setNotificationMenuOpen(false);
                setMobileMenuOpen(false);
                setExploreMenuOpen(false);
              }}
              aria-label="User menu"
              aria-expanded={profileMenuOpen}
              aria-controls="profile-menu"
            >
              <span className="trigger-avatar">
                {/* Initials on the brand navy, never the account photo: Google's
                    default photo is a coloured letter tile that broke the theme. */}
                {isAuthenticated && initials ? (
                  <span className="avatar-initials" aria-hidden="true">{initials}</span>
                ) : (
                  <User size={20} weight="fill" />
                )}
              </span>
              <span className="trigger-copy" aria-hidden="true">
                <span className="trigger-name">{isAuthenticated ? displayName : 'Sign in'}</span>
                <span className="trigger-meta">{isAuthenticated ? tierLabel : 'Your account'}</span>
              </span>
              <CaretDown
                size={14}
                weight="bold"
                className={`profile-caret ${profileMenuOpen ? 'open' : ''}`}
                aria-hidden="true"
              />
            </button>

            {profileMenuOpen && (
              <div className={`dropdown-menu profile-dropdown${isAuthenticated ? ' account-popup' : ''}`} id="profile-menu">
                {isAuthenticated ? (
                  <>
                    <div className="profile-header">
                      <div className="profile-avatar">
                        {initials ? (
                          <span className="avatar-initials" aria-hidden="true">{initials}</span>
                        ) : (
                          <User size={20} weight="light" />
                        )}
                      </div>
                      <div className="profile-info">
                        <span className="profile-name">{displayName}</span>
                        <span className="profile-email">{user?.email}</span>
                      </div>
                      <span className="profile-tier">{tierLabel}</span>
                    </div>
                    <div className="account-popup-links">
                      {isAdmin && (
                        <Link href="/admin" className="quick-link" onClick={() => setProfileMenuOpen(false)}>
                          <span className="quick-link-icon"><Gauge size={18} weight="duotone" aria-hidden="true" /></span>
                          <span className="quick-link-copy"><strong>Admin panel</strong></span>
                          <CaretRight className="account-popup-caret" size={15} aria-hidden="true" />
                        </Link>
                      )}
                      <Link href="/projects" className="quick-link" onClick={() => setProfileMenuOpen(false)}>
                        <span className="quick-link-icon"><Folders size={18} weight="duotone" aria-hidden="true" /></span>
                        <span className="quick-link-copy"><strong>My projects</strong></span>
                        <CaretRight className="account-popup-caret" size={15} aria-hidden="true" />
                      </Link>
                      <Link href="/settings" className="quick-link" aria-current={pathname === '/settings' ? 'page' : undefined} onClick={() => setProfileMenuOpen(false)}>
                        <span className="quick-link-icon"><Gear size={18} weight="duotone" aria-hidden="true" /></span>
                        <span className="quick-link-copy"><strong>Account settings</strong></span>
                        <CaretRight className="account-popup-caret" size={15} aria-hidden="true" />
                      </Link>
                      <Link href="/support" className="quick-link" aria-current={pathname === '/support' ? 'page' : undefined} onClick={() => setProfileMenuOpen(false)}>
                        <span className="quick-link-icon"><ChatCircleText size={18} weight="duotone" aria-hidden="true" /></span>
                        <span className="quick-link-copy"><strong>Help &amp; support</strong></span>
                        <CaretRight className="account-popup-caret" size={15} aria-hidden="true" />
                      </Link>
                    </div>
                    <div className="account-popup-footer">
                      <button type="button" className="menu-item logout" onClick={handleSignOut}>
                        <SignOut size={18} weight="duotone" aria-hidden="true" />
                        Sign out
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="auth-prompt">
                      <div className="auth-intro">
                        <strong>Keep your estimates moving</strong>
                        <span>Sign in to save projects, BOQs and supplier activity.</span>
                      </div>
                      <Link
                        href="/auth/login"
                        className="auth-btn auth-btn-primary"
                        onClick={() => setProfileMenuOpen(false)}
                      >
                        Sign In
                      </Link>
                      <Link
                        href="/auth/signup"
                        className="auth-btn auth-btn-secondary"
                        onClick={() => setProfileMenuOpen(false)}
                      >
                        Create Account
                      </Link>
                    </div>
                    <div className="menu-divider" />
                    <div className="menu-section compact">
                      <span className="menu-section-label menu-section-label-secondary">Join the directory</span>
                      <Link
                        href="/supplier/register"
                        className="quick-link"
                        onClick={() => setProfileMenuOpen(false)}
                      >
                        <span className="quick-link-icon"><Storefront size={17} weight="duotone" /></span>
                        <span className="quick-link-copy"><strong>Register as a supplier</strong></span>
                      </Link>
                      <Link
                        href="/contractor/register"
                        className="quick-link"
                        onClick={() => setProfileMenuOpen(false)}
                      >
                        <span className="quick-link-icon"><Briefcase size={17} weight="duotone" /></span>
                        <span className="quick-link-copy"><strong>Register as a contractor</strong></span>
                      </Link>
                    </div>
                    <div className="menu-divider" />
                    <div className="menu-section compact">
                      <span className="menu-section-label menu-section-label-secondary">Explore</span>
                      <Link
                        href="/marketplace"
                        className="quick-link"
                        onClick={() => setProfileMenuOpen(false)}
                      >
                        <span className="quick-link-icon"><Storefront size={17} weight="duotone" /></span>
                        <span className="quick-link-copy"><strong>Browse marketplace</strong></span>
                      </Link>
                      <Link
                        href="/market-insights"
                        className="quick-link"
                        onClick={() => setProfileMenuOpen(false)}
                      >
                        <span className="quick-link-icon"><ChartLineUp size={17} weight="duotone" /></span>
                        <span className="quick-link-copy"><strong>Live material prices</strong></span>
                      </Link>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Mobile Menu Toggle */}
          <button
            className="mobile-toggle"
            onClick={() => {
              setMobileMenuOpen(!mobileMenuOpen);
              setProfileMenuOpen(false);
              setNotificationMenuOpen(false);
              setExploreMenuOpen(false);
            }}
            aria-label={mobileMenuOpen ? 'Close navigation' : 'Open navigation'}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-navigation"
          >
            {mobileMenuOpen ? <X size={24} /> : <List size={24} />}
          </button>
        </div>
      </div>

      {/* Mobile Menu */}
      {mobileMenuOpen && (
        <div className="mobile-menu" id="mobile-navigation">
          <nav className="mobile-nav">
            {isAdmin && (
              <Link
                href="/admin"
                className={`mobile-nav-link admin ${pathname.startsWith('/admin') ? 'active' : ''}`}
                onClick={() => setMobileMenuOpen(false)}
              >
                <Gauge size={18} weight="duotone" aria-hidden="true" />
                Admin Panel
              </Link>
            )}
            {navItems
              .filter((item) => !item.adminOnly || isAdmin)
              .map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive(item) ? 'page' : undefined}
                className={`mobile-nav-link ${isActive(item) ? 'active' : ''}`}
                onClick={() => setMobileMenuOpen(false)}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      )}

      <style jsx>{`
        .top-navbar {
          position: sticky;
          top: 0;
          z-index: 100;
          background: var(--studio-midnight);
          border-bottom: 1px solid var(--studio-line);
        }

        .navbar-container {
          max-width: 1280px;
          margin: 0 auto;
          padding: 0 24px;
          height: 64px;
          display: flex;
          align-items: center;
          justify-content: space-between;
        }

        /* :global because the class sits on a next/link <Link>, which
           styled-jsx does not scope: written as .logo this matched nothing,
           so the icon stacked above the name instead of beside it. */
        :global(a.zim-navbar-logo) {
          min-height: 44px;
          display: flex;
          align-items: center;
          gap: 10px;
          text-decoration: none;
          flex-shrink: 0;
        }

        .logo-icon {
          padding: 3px;
          border-radius: 7px;
          background: var(--color-white);
          display: flex;
          align-items: center;
          justify-content: center;
        }

        /* Nav links styles */
        .desktop-nav {
          display: flex;
          align-items: center;
          gap: 3px;
        }

        .desktop-nav :global(.nav-link) {
          position: relative;
          display: flex;
          align-items: center;
          gap: 6px;
          white-space: nowrap;
          padding: 10px 12px;
          min-height: 44px;
          border-radius: 7px;
          font-size: 0.9375rem; /* Slightly larger for readability */
          font-weight: 500;
          color: var(--studio-muted);
          text-decoration: none;
          transition: none;
        }

        .nav-menu-container {
          position: relative;
        }

        .nav-menu-trigger {
          border: 0;
          background: transparent;
          cursor: pointer;
          font-family: inherit;
        }

        .nav-dropdown {
          position: absolute;
          top: calc(100% + 8px);
          right: -12px;
          width: 276px;
          padding: 8px;
          background: var(--color-surface-elevated);
          border: 1px solid var(--color-panel-border);
          border-radius: 8px;
          box-shadow: 0 18px 44px rgba(11, 31, 59, 0.16);
          animation: none;
        }

        .nav-dropdown-label {
          display: block;
          padding: 6px 8px 7px;
          color: var(--color-text-muted);
          font-size: 12px;
          font-weight: 750;
          letter-spacing: 0;
          text-transform: uppercase;
        }

        :global(.nav-dropdown-link) {
          display: flex;
          flex-direction: column;
          gap: 3px;
          padding: 10px 9px;
          border-radius: 6px;
          color: var(--color-text-secondary);
          text-decoration: none;
          transition: none;
        }
        :global(.nav-dropdown-link.active) {
          color: var(--color-link-default);
          background: var(--color-nav-item-active);
        }
        @media (hover: hover) and (pointer: fine) {
        @media (hover: hover) and (pointer: fine) {
            :global(.nav-dropdown-link:hover) {
                color: var(--color-heading);
                background: var(--color-nav-item-active);
          }
        }
        }

        :global(.nav-dropdown-link strong) {
          font-size: 0.82rem;
          font-weight: 700;
          line-height: 1.2;
        }

        :global(.nav-dropdown-link small) {
          color: var(--color-text-muted);
          font-size: 12px;
          line-height: 1.3;
        }

        .desktop-nav :global(.nav-link.active) {
          color: var(--studio-brass);
          background: var(--studio-steel);
        }
        @media (hover: hover) and (pointer: fine) {
          .desktop-nav :global(.nav-link:hover) {
            background: var(--studio-steel);
            color: var(--color-on-navy);
          }
        }
        .top-navbar :global(:focus-visible) {
          outline: 2px solid var(--color-focus-ring);
          outline-offset: 2px;
        }
        .navbar-container > :global(a:focus-visible),
        .desktop-nav :global(.nav-link:focus-visible),
        .menu-container > button:focus-visible,
        .mobile-toggle:focus-visible { outline-color: var(--studio-brass); }

        .navbar-right {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        :global(.admin-panel-link) {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          min-height: 40px;
          padding: 0 12px;
          border: 1px solid var(--color-border);
          border-radius: 7px;
          color: var(--color-heading);
          background: var(--color-surface-raised);
          font-size: 0.78rem;
          font-weight: 700;
          text-decoration: none;
          white-space: nowrap;
          transition: none;
        }
        :global(.admin-panel-link.active) {
          border-color: var(--color-link);
          background: var(--color-accent-muted);
        }
        @media (hover: hover) and (pointer: fine) {
        @media (hover: hover) and (pointer: fine) {
            :global(.admin-panel-link:hover) {
                border-color: var(--color-link);
                background: var(--color-accent-muted);
          }
        }
        }

        /* Generic Menu Container */
        .menu-container {
          position: relative;
        }

        /* Dropdowns */
        .dropdown-menu {
          position: absolute;
          top: calc(100% + 12px);
          right: -8px;
          width: 300px;
          background: var(--color-surface-elevated);
          border: 1px solid var(--color-panel-border);
          border-radius: 8px;
          box-shadow: 0 18px 44px rgba(11, 31, 59, 0.16);
          z-index: 200;
          overflow: hidden;
          animation: menu-enter 150ms var(--ease-out);
          transform-origin: top right;
        }

        @keyframes menu-enter { from { opacity: 0; transform: translateY(-3px) scale(.98); } to { opacity: 1; transform: none; } }

        .notification-dropdown {
          width: 320px;
        }



        /* Icon Buttons */
        .icon-btn {
          width: 40px;
          height: 40px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: transparent;
          border: 1px solid transparent;
          border-radius: 12px;
          color: var(--studio-muted);
          cursor: pointer;
          transition: none;
        }
        .icon-btn.active {
          background: var(--studio-steel);
          color: var(--color-on-navy);
        }
        @media (hover: hover) and (pointer: fine) {
        @media (hover: hover) and (pointer: fine) {
            .icon-btn:hover {
                background: var(--studio-steel);
                color: var(--color-on-navy);
          }
        }
        }

        .notification-btn {
          position: relative;
        }

        .notification-dot {
          position: absolute;
          top: 10px;
          right: 10px;
          width: 8px;
          height: 8px;
          background: var(--color-indicator-danger);
          border-radius: 50%;
          border: 2px solid var(--color-white);
        }

        /* User Button */
        .user-btn {
          width: auto;
          min-width: 40px;
          height: 40px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: var(--studio-steel);
          border: 1px solid var(--studio-line);
          border-radius: 8px;
          color: var(--studio-ink);
          cursor: pointer;
          transition: none;
          padding: 0 8px 0 0;
          gap: 8px;
        }
        .user-btn.active {
          border-color: var(--color-link);
          box-shadow: 0 0 0 3px var(--color-focus-wash);
        }
        @media (hover: hover) and (pointer: fine) {
        @media (hover: hover) and (pointer: fine) {
            .user-btn:hover {
                border-color: var(--color-link);
                box-shadow: 0 0 0 3px var(--color-focus-wash);
          }
        }
        }

        .trigger-avatar {
          width: 38px;
          height: 38px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex: 0 0 auto;
          overflow: hidden;
          border-radius: 7px 0 0 7px;
          color: var(--color-on-navy);
          background: var(--color-primary);
        }

        .avatar-initials {
          font-size: 0.8125rem;
          font-weight: 700;
          letter-spacing: 0.02em;
          line-height: 1;
        }

        .user-btn .user-avatar-img {
          width: 100%;
          height: 100%;
          object-fit: cover;
        }

        .trigger-copy {
          max-width: 108px;
          min-width: 0;
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 1px;
          text-align: left;
        }

        .trigger-name,
        .trigger-meta {
          max-width: 100%;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .trigger-name {
          color: var(--studio-ink);
          font-size: 0.78rem;
          font-weight: 700;
          line-height: 1.2;
        }

        .trigger-meta {
          color: var(--studio-muted);
          font-size: 12px;
          line-height: 1.2;
        }

        .profile-caret {
          color: var(--studio-muted);
          transition: none;
        }

        .profile-caret.open {
          transform: rotate(180deg);
        }

        /* Profile Menu Content */
        .profile-header {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 16px;
          background: var(--color-profile-header-bg);
          border-bottom: 1px solid var(--color-border-light);
        }

        .profile-avatar {
          width: 40px;
          height: 40px;
          border-radius: 10px;
          background: var(--color-primary);
          display: flex;
          align-items: center;
          justify-content: center;
          color: var(--color-on-navy);
          overflow: hidden;
          font-size: 0.875rem;
        }

        .profile-avatar img {
            width: 100%;
            height: 100%;
            object-fit: cover;
        }

        .profile-info {
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 2px;
          min-width: 0;
        }

        .profile-name {
          font-weight: 600;
          font-size: 0.9rem;
          color: var(--color-text);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .profile-email {
          font-size: 0.75rem;
          color: var(--color-text-secondary);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .profile-tier {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            font-size: 12px;
            font-weight: 700;
            text-transform: uppercase;
            letter-spacing: 0;
            padding: 3px 7px;
            border-radius: 4px;
            width: fit-content;
            margin-top: 2px;
        }

        .account-popup {
          border-radius: 16px;
          background: var(--color-popover);
          box-shadow: 0 16px 36px rgba(11, 31, 59, 0.24);
        }

        .account-popup .profile-header {
          padding: 18px;
          background: var(--color-sheet);
          border: 0;
        }

        .account-popup .profile-avatar {
          width: 46px;
          height: 46px;
          flex: none;
          background: var(--color-selected-surface);
          color: var(--color-selected-ink);
        }

        .account-popup .profile-avatar .avatar-initials { color: inherit; }
        .account-popup .profile-name { color: var(--color-on-navy); font-size: 1rem; }
        .account-popup .profile-email { color: var(--color-muted-on-navy); }
        .account-popup .profile-tier {
          flex: none;
          margin: 0 0 0 auto;
          white-space: nowrap;
          border-radius: 999px;
          background: var(--color-selected-surface);
          color: var(--color-selected-ink);
          text-transform: none;
        }

        .account-popup-links { padding: 6px 10px; }
        .account-popup-links :global(.quick-link) {
          min-height: 50px;
          background: var(--color-sheet-card);
          color: var(--color-text);
        }
        .account-popup-links :global(.quick-link[aria-current="page"]),
        .account-popup-links :global(.quick-link:active) {
          background: var(--color-info-bg);
          color: var(--color-info-fg);
        }
        @media (hover: hover) and (pointer: fine) {
          .account-popup-links :global(.quick-link:hover) {
            background: var(--color-info-bg);
            color: var(--color-info-fg);
          }
        }
        .account-popup-links :global(.quick-link) + :global(.quick-link) {
          border-top: 1px solid var(--color-border-light);
        }
        .account-popup-links .quick-link-icon { border-radius: 9px; }
        .account-popup-links :global(.account-popup-caret) { margin-inline-start: auto; color: var(--color-text-secondary); }
        .account-popup-footer {
          padding: 4px 10px;
          border-top: 1px solid var(--color-border-light);
        }
        .account-popup-footer .logout {
          min-height: 44px;
          padding-inline: 14px;
          border-radius: 8px;
          color: var(--color-danger-fg);
        }
        .account-popup-links :global(.quick-link:focus-visible),
        .account-popup-footer .logout:focus-visible {
          outline: 2px solid var(--color-link-strong);
          outline-offset: -2px;
        }

        .menu-divider {
          height: 1px;
          background: var(--color-border-light);
          margin: 4px 0;
        }

        .menu-section {
          padding: 10px 8px;
        }

        .menu-section.compact {
          padding-bottom: 8px;
        }

        .menu-section-label {
          display: block;
          padding: 0 8px 6px;
          color: var(--color-text-muted);
          font-size: 12px;
          font-weight: 750;
          letter-spacing: 0;
          text-transform: uppercase;
        }

        .menu-section-label-secondary {
          font-size: 12px;
          text-decoration-line: underline;
          text-decoration-color: currentColor;
          text-decoration-thickness: 1px;
          text-underline-offset: 3px;
        }

        /* Signed-out state — primary/secondary pill buttons, matching a
           two-tier sign-in/create-account hierarchy rather than one small
           text link. */
        .auth-prompt {
          padding: 16px;
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .auth-intro {
          display: flex;
          flex-direction: column;
          gap: 4px;
          margin-bottom: 3px;
        }

        .auth-intro strong {
          color: var(--color-text);
          font-size: 0.92rem;
          font-weight: 750;
          line-height: 1.25;
        }

        .auth-intro span {
          color: var(--color-text-muted);
          font-size: 12px;
          line-height: 1.4;
        }

        /* Same styled-jsx + <Link> scoping limitation as .mobile-nav-link
           above — these render on Link, so they need :global() to match. */
        :global(.auth-btn) {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 100%;
          padding: 12px 16px;
          border-radius: 7px;
          font-size: 0.9rem;
          font-weight: 600;
          text-decoration: none;
          cursor: pointer;
          transition: none;
          box-sizing: border-box;
        }

        :global(.auth-btn-primary) {
          background: var(--color-account-action);
          color: var(--color-white);
          border: 1px solid var(--color-account-action);
        }
        @media (hover: hover) and (pointer: fine) {
        @media (hover: hover) and (pointer: fine) {
            :global(.auth-btn-primary:hover) {
                background: var(--color-account-action-hover);
          }
        }
        }

        :global(.auth-btn-secondary) {
          background: transparent;
          color: var(--color-heading);
          border: 1px solid var(--color-heading);
        }
        @media (hover: hover) and (pointer: fine) {
        @media (hover: hover) and (pointer: fine) {
            :global(.auth-btn-secondary:hover) {
                background: var(--color-primary-bg);
          }
        }
        }

        /* Sign-in-free quick actions below the auth buttons. Dedicated class
           (not a reuse of .menu-item, which has this same Link + styled-jsx
           scoping issue) so padding/font-size/color are guaranteed to apply. */
        :global(.quick-link) {
          display: flex;
          align-items: center;
          gap: 11px;
          width: 100%;
          padding: 9px 8px;
          font-size: 0.8125rem;
          font-weight: 500;
          color: var(--color-text-secondary);
          text-decoration: none;
          box-sizing: border-box;
          transition: none;
          border-radius: 6px;
        }
        @media (hover: hover) and (pointer: fine) {
        @media (hover: hover) and (pointer: fine) {
            :global(.quick-link:hover) {
                background: var(--color-nav-item-active);
                color: var(--color-heading);
          }
        }
        }

        :global(.admin-quick-link) {
          color: var(--color-heading);
          background: var(--color-nav-item-active);
        }

        .quick-link-icon {
          width: 32px;
          height: 32px;
          flex: 0 0 auto;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 9px;
          border: 1px solid var(--icon-tile-border);
          color: var(--icon-tile-ink);
          background: var(--icon-tile-bg);
        }
        .quick-link-icon :global(svg [opacity='0.2']) { fill: var(--icon-tile-accent); opacity: 0.85; }

        .quick-link-copy {
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .quick-link-copy strong {
          color: inherit;
          font-size: 0.82rem;
          font-weight: 650;
          line-height: 1.2;
        }

        .quick-link-copy small {
          color: var(--color-text-muted);
          font-size: 12px;
          line-height: 1.25;
        }

        .menu-item {
          display: flex;
          align-items: center;
          gap: 12px;
          width: 100%;
          padding: 11px 16px;
          font-size: 0.875rem;
          font-weight: 500;
          color: var(--color-text-secondary);
          background: none;
          border: none;
          text-decoration: none;
          cursor: pointer;
          transition: none;
          text-align: left;
        }
        @media (hover: hover) and (pointer: fine) {
        @media (hover: hover) and (pointer: fine) {
            .menu-item:hover {
                background: var(--color-menu-item-hover);
                color: var(--color-text);
          }
        }
        }

        .menu-item.upgrade { color: var(--color-link-bright); }
        .menu-item.logout { color: var(--color-indicator-danger); }
        @media (hover: hover) and (pointer: fine) {
        @media (hover: hover) and (pointer: fine) {
            .menu-item.logout:hover {
                background: var(--color-danger-bg);
          }
        }
        }

        /* Notifications Specific */
        .dropdown-header {
            padding: 16px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            border-bottom: 1px solid var(--color-border-light);
        }

        .dropdown-header h3 {
            margin: 0;
            font-size: 0.95rem;
            font-weight: 600;
            color: var(--color-text);
        }

        .notification-list {
            max-height: 320px;
            overflow-y: auto;
        }

        .notification-empty {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 8px;
            padding: 28px 16px;
            color: var(--color-text-muted);
        }

        .notification-empty p {
            margin: 0;
            font-size: 0.85rem;
            font-weight: 500;
        }

        .notification-item {
            padding: 12px 16px;
            display: grid;
            grid-template-columns: auto 1fr auto;
            gap: 12px;
            align-items: start;
            border-bottom: 1px solid var(--color-border-light);
            transition: none;
            cursor: pointer;
        }
        @media (hover: hover) and (pointer: fine) {
        @media (hover: hover) and (pointer: fine) {
            .notification-item:hover {
                background: var(--color-menu-item-hover);
          }
        }
        }

        .notification-item:last-child { border-bottom: none; }

        .notification-item.unread {
            background: var(--color-surface-subtle);
        }

        .notification-icon {
            width: 32px;
            height: 32px;
            border-radius: 50%;
            background: var(--color-info-bg);
            color: var(--color-indicator-blue);
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
        }

        .notification-content {
            display: flex;
            flex-direction: column;
            gap: 2px;
        }

        .notification-title {
            margin: 0;
            font-size: 0.85rem;
            font-weight: 600; /* Bolder title */
            color: var(--color-text);
            line-height: 1.4;
        }

        .notification-time {
            font-size: 0.75rem;
            color: var(--color-text-muted);
        }

        .unread-dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            background: var(--color-link-bright);
            margin-top: 6px;
        }

        .dropdown-footer {
            padding: 12px;
            text-align: center;
            background: var(--color-menu-item-hover);
            border-top: 1px solid var(--color-border-light);
        }

        .view-all-link {
            font-size: 0.8rem;
            font-weight: 600;
            color: var(--color-text-secondary);
            text-decoration: none;
        }
        @media (hover: hover) and (pointer: fine) {
        @media (hover: hover) and (pointer: fine) {
            .view-all-link:hover {
                color: var(--color-heading);
          }
        }
        }

        .mobile-menu, .mobile-toggle {
          display: none;
        }

        /* Mobile nav links — previously had no rules at all, so they fell
           back to default inline <a> layout and ran together as one line
           of text with no spacing. */
        .mobile-nav {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        /* styled-jsx can only auto-scope intrinsic HTML tags (div, nav, a);
           it cannot inject its scope class into a custom component like
           next/link's <Link>, so a plain scoped rule here would compile
           correctly but never match the rendered element. :global() opts
           these out of scoping so they apply as plain class selectors. */
        :global(.mobile-nav-link) {
          display: block;
          padding: 12px 16px;
          border-radius: 10px;
          font-size: 0.95rem;
          font-weight: 500;
          color: var(--color-text-secondary);
          text-decoration: none;
          transition: none;
        }
        @media (hover: hover) and (pointer: fine) {
        @media (hover: hover) and (pointer: fine) {
            :global(.mobile-nav-link:hover) {
                background: var(--color-nav-hover);
                color: var(--color-text);
          }
        }
        }

        :global(.mobile-nav-link.active) {
          background: var(--color-primary-bg);
          color: var(--color-link-default);
          font-weight: 600;
        }

        :global(.mobile-nav-link.admin) {
          display: flex;
          align-items: center;
          gap: 9px;
          margin-bottom: 6px;
          border: 1px solid var(--color-border);
          color: var(--color-heading);
          font-weight: 700;
        }

        /* Typography - Concept */
        .logo-text { font-size: 1.25rem; font-weight: 800; color: var(--studio-ink); letter-spacing: -0.03em; }

        @media (max-width: 1100px) {
          .desktop-nav { display: none; }
          .mobile-toggle { color: var(--studio-ink); display: flex; align-items: center; justify-content: center; border: none; background: none; width: 40px; height: 40px; }
          .mobile-menu { max-height: calc(100dvh - 125px); overflow-y: auto; display: block; border-top: 1px solid var(--color-border-light); background: var(--color-surface-elevated); padding: 16px; }
          .notification-btn { display: none; }
        }

        @media (max-width: 640px) {
          .navbar-container { padding: 0 12px; height: 50px; }
          .navbar-right { gap: 4px; }
          .logo-text { font-size: 1.05rem; }
          :global(a.zim-navbar-logo) { gap: 8px; }
          .trigger-copy,
          .profile-caret { display: none; }
          .user-btn {
            width: 44px;
            height: 44px;
            padding: 0;
            gap: 0;
            border: 0;
            border-radius: 9px;
            background: var(--color-primary);
          }
          :global(.admin-panel-link) { width: 40px; padding: 0; justify-content: center; }
          :global(.admin-panel-link span) { display: none; }
          .trigger-avatar {
            width: 100%;
            height: 100%;
            border-radius: inherit;
            background: transparent;
          }
          .trigger-avatar .avatar-initials {
            color: var(--color-gold-on-navy);
            font-size: 1rem;
          }
          .profile-dropdown {
            position: fixed;
            top: 64px;
            left: 12px;
            right: 12px;
            width: auto;
            max-height: calc(100dvh - 148px);
            overflow-y: auto;
          }
        }

        @media (max-width: 380px) {
          .navbar-container:has(:global(.admin-panel-link)) .logo-text { display: none; }
        }
        @media (prefers-reduced-motion: reduce) {
          .dropdown-menu,
          .nav-dropdown { animation: none; }
          .profile-caret { transition: none; }
        }
        @media (max-width: 767px) {
          .user-btn, .mobile-toggle { min-width: 44px; min-height: 44px; }
        }
      `}</style>
    </header>
  );
}
