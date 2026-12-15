'use client';

import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { User, Session, AuthError } from '@supabase/supabase-js';
import { hasSupabaseConfig, supabase } from '@/lib/supabase';
import { Profile, TIER_LIMITS } from '@/lib/database.types';
import { getBrowserSiteUrl } from '@/lib/siteUrl';
import { resetAnalyticsIdentity } from '@/lib/productAnalytics';

interface AuthState {
    user: User | null;
    profile: Profile | null;
    session: Session | null;
    isLoading: boolean;
    isAuthenticated: boolean;
}

type EditableProfile = Pick<
    Profile,
    | 'full_name'
    | 'avatar_url'
    | 'preferred_currency'
    | 'phone_number'
    | 'whatsapp_reminders'
    | 'notify_email'
    | 'notify_whatsapp'
    | 'notify_push'
    | 'notify_rfq'
    | 'notify_quote_updates'
    | 'notify_price_alerts'
    | 'notify_project_reminders'
>;

interface AuthContextType extends AuthState {
    // Auth methods
    signUp: (email: string, password: string, fullName?: string) => Promise<{ error: AuthError | null; data?: { user: User | null; session: Session | null } }>;
    signIn: (email: string, password: string) => Promise<{ error: AuthError | null }>;
    signInWithGoogle: () => Promise<{ error: AuthError | null }>;
    signInWithGoogleIdToken: (token: string, nonce: string) => Promise<{ error: AuthError | null }>;
    signOut: () => Promise<void>;

    // Profile methods
    refreshProfile: () => Promise<void>;
    updateProfile: (updates: Partial<EditableProfile>) => Promise<{ error: Error | null }>;

    // Tier helpers
    canCreateProject: () => boolean;
    canUseAIFeatures: () => boolean;
    canUseAdvancedExport: () => boolean;
    projectCount: number;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [profile, setProfile] = useState<Profile | null>(null);
    const [session, setSession] = useState<Session | null>(null);
    const [isLoading, setIsLoading] = useState(hasSupabaseConfig);
    const [projectCount, setProjectCount] = useState(0);
    const projectCountRefreshTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Fetch user profile from database
    const fetchProfile = useCallback(async (userId: string) => {
        const { data, error } = await supabase
            .from('profiles')
            .select('*')
            .eq('id', userId)
            .single();

        if (error) {
            console.error('Error fetching profile:', error);
            return null;
        }

        return data as Profile;
    }, []);

    // Fetch user's project count
    const fetchProjectCount = useCallback(async (userId: string) => {
        const { count, error } = await supabase
            .from('projects')
            .select('*', { count: 'exact', head: true })
            .eq('owner_id', userId)
            .neq('status', 'archived');

        if (error) {
            console.error('Error fetching project count:', error);
            return 0;
        }

        return count || 0;
    }, []);

    // Projects shared to this person's email before they had an account (or
    // while signed out) are attached here (migration 055). Once per user per
    // page load; cheap when there is nothing waiting.
    const linkedInvitesFor = useRef<string | null>(null);
    const linkProjectInvites = useCallback(async (userId: string) => {
        if (linkedInvitesFor.current === userId) return;
        linkedInvitesFor.current = userId;
        try {
            await supabase.rpc('link_my_project_invites' as never);
        } catch {
            // Not fatal: tried again on the next sign-in or page load.
            linkedInvitesFor.current = null;
        }
    }, []);

    // Initialize auth state
    useEffect(() => {
        // Public estimates can run without a backend. Never open a session or
        // subscribe to auth events until both client settings are available.
        if (!hasSupabaseConfig) return;

        const initializeAuth = async () => {
            try {
                // Get current session
                const { data: { session: currentSession } } = await supabase.auth.getSession();

                if (currentSession?.user) {
                    setSession(currentSession);
                    setUser(currentSession.user);
                    // Before counting projects, so a newly shared one is counted.
                    await linkProjectInvites(currentSession.user.id);

                    const userProfile = await fetchProfile(currentSession.user.id);
                    setProfile(userProfile);

                    const count = await fetchProjectCount(currentSession.user.id);
                    setProjectCount(count);
                }
            } catch (error) {
                console.error('Error initializing auth:', error);
            } finally {
                setIsLoading(false);
            }
        };

        initializeAuth();

        // Listen for auth changes
        const { data: { subscription } } = supabase.auth.onAuthStateChange(
            async (event, newSession) => {
                if (event === 'SIGNED_OUT') resetAnalyticsIdentity();
                setSession(newSession);
                setUser(newSession?.user ?? null);

                if (newSession?.user) {
                    // Small delay to allow profile trigger to complete
                    setTimeout(async () => {
                        await linkProjectInvites(newSession.user.id);
                        const userProfile = await fetchProfile(newSession.user.id);
                        // Supabase re-emits auth events on things like tab focus and
                        // token refresh. A refetch that fails must not wipe a profile
                        // we already have — screens that gate on it (the admin shell)
                        // would otherwise sit on "Loading…" forever.
                        if (userProfile) {
                            setProfile(userProfile);
                        }

                        const count = await fetchProjectCount(newSession.user.id);
                        setProjectCount(count);
                    }, 100);
                } else {
                    setProfile(null);
                    setProjectCount(0);
                }

                setIsLoading(false);
            }
        );

        return () => {
            subscription.unsubscribe();
        };
    }, [fetchProfile, fetchProjectCount, linkProjectInvites]);

    // Sign up with email and password
    const signUp = useCallback(async (email: string, password: string, fullName?: string) => {
        const siteUrl = getBrowserSiteUrl();
        const { data, error } = await supabase.auth.signUp({
            email,
            password,
            options: {
                data: {
                    full_name: fullName,
                },
                emailRedirectTo: `${siteUrl}/auth/callback`,
            },
        });

        return { error, data };
    }, []);

    // Sign in with email and password
    const signIn = useCallback(async (email: string, password: string) => {
        const { error } = await supabase.auth.signInWithPassword({
            email,
            password,
        });

        return { error };
    }, []);

    // Sign in with Google OAuth.
    //
    // The redirect flow. Kept as the fallback for when NEXT_PUBLIC_GOOGLE_CLIENT_ID
    // is unset, because it works with no extra configuration — at the cost of
    // Google's sign-in screen naming the Supabase host rather than ours. See
    // lib/googleIdentity.ts for why that string cannot be changed here.
    const signInWithGoogle = useCallback(async () => {
        const { error } = await supabase.auth.signInWithOAuth({
            provider: 'google',
            options: {
                redirectTo: `${window.location.origin}/auth/callback`,
            },
        });

        return { error };
    }, []);

    // Exchanges a Google ID token obtained in the browser for a Supabase
    // session. No redirect through Supabase, so Google shows our own origin.
    const signInWithGoogleIdToken = useCallback(async (token: string, nonce: string) => {
        const { error } = await supabase.auth.signInWithIdToken({
            provider: 'google',
            token,
            nonce,
        });

        return { error };
    }, []);

    // Sign out
    const signOut = useCallback(async () => {
        await supabase.auth.signOut();
        setUser(null);
        setProfile(null);
        setSession(null);
        setProjectCount(0);
    }, []);

    // Refresh profile data
    const refreshProfile = async () => {
        if (!user) return;

        const userProfile = await fetchProfile(user.id);
        setProfile(userProfile);

        const count = await fetchProjectCount(user.id);
        setProjectCount(count);
    };

    // Update profile
    const updateProfile = async (updates: Partial<EditableProfile>) => {
        if (!user) {
            return { error: new Error('Not authenticated') };
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { error } = await (supabase as any)
            .from('profiles')
            .update(updates)
            .eq('id', user.id);

        if (!error) {
            await refreshProfile();
        }

        return { error: error ? new Error(error.message) : null };
    };

    // Tier check helpers
    const canCreateProject = () => {
        if (!profile) return false;
        const limits = TIER_LIMITS[profile.tier];
        return projectCount < limits.maxProjects;
    };

    const canUseAIFeatures = () => {
        if (!profile) return false;
        return TIER_LIMITS[profile.tier].aiFeatures;
    };

    const canUseAdvancedExport = () => {
        if (!profile) return false;
        return TIER_LIMITS[profile.tier].advancedExport;
    };

    // Keep project usage counters fresh after create/archive/delete operations.
    useEffect(() => {
        if (!user?.id) return;

        const scheduleCountRefresh = () => {
            if (projectCountRefreshTimeoutRef.current) {
                clearTimeout(projectCountRefreshTimeoutRef.current);
            }
            projectCountRefreshTimeoutRef.current = setTimeout(async () => {
                const count = await fetchProjectCount(user.id);
                setProjectCount(count);
            }, 250);
        };

        const channel = supabase
            .channel(`auth-project-count-${user.id}`)
            .on(
                'postgres_changes',
                {
                    event: '*',
                    schema: 'public',
                    table: 'projects',
                    filter: `owner_id=eq.${user.id}`,
                },
                () => {
                    scheduleCountRefresh();
                }
            )
            .subscribe();

        return () => {
            if (projectCountRefreshTimeoutRef.current) {
                clearTimeout(projectCountRefreshTimeoutRef.current);
                projectCountRefreshTimeoutRef.current = null;
            }
            void supabase.removeChannel(channel);
        };
    }, [fetchProjectCount, user?.id]);

    // Memoised, because this object is handed to every useAuth() consumer in the
    // app. Rebuilt on each render it made all of them re-render whenever
    // anything here changed, and handed out a fresh signInWithGoogleIdToken
    // every time — which is one of the two things that had the Google button
    // rebuilding itself mid-typing on the login page.
    //
    // refreshProfile, updateProfile and the tier helpers stay unmemoised on
    // purpose: they close over `user`, `profile` and `projectCount`, so a
    // useCallback would need those as dependencies and change just as often.
    // Listing them here is honest about that rather than hiding it behind a
    // wrapper that does nothing.
    const value: AuthContextType = useMemo(() => ({
        user,
        profile,
        session,
        isLoading,
        isAuthenticated: !!user,
        signUp,
        signIn,
        signInWithGoogle,
        signInWithGoogleIdToken,
        signOut,
        refreshProfile,
        updateProfile,
        canCreateProject,
        canUseAIFeatures,
        canUseAdvancedExport,
        projectCount,
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [
        user, profile, session, isLoading, projectCount,
        signUp, signIn, signInWithGoogle, signInWithGoogleIdToken, signOut,
    ]);

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
}
