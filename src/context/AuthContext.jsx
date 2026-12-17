import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
} from 'react';
import { supabase } from '../config/supabase';
import { recordActivityLog } from '../services/auditService';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  const fetchProfile = useCallback(async (userId) => {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, role, simple_mode, is_active')
      .eq('id', userId)
      .single();

    if (error) {
      console.error('Profile fetch error:', error.message);
      return null;
    }
    return data;
  }, []);

  useEffect(() => {
    let mounted = true;

    const initAuth = async () => {
      const {
        data: { session: currentSession },
      } = await supabase.auth.getSession();
      if (!mounted) return;

      setSession(currentSession);
      if (currentSession?.user) {
        const userProfile = await fetchProfile(currentSession.user.id);
        if (mounted) {
          if (userProfile && userProfile.is_active === false) {
            await supabase.auth.signOut();
            setProfile(null);
            setSession(null);
            setAuthError(
              'Your account has been deactivated. Contact Super Admin.'
            );
          } else {
            setProfile(userProfile);
          }
        }
      }
      if (mounted) setLoading(false);
    };

    initAuth();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);

      if (nextSession?.user) {
        const userProfile = await fetchProfile(nextSession.user.id);
        if (!mounted) return;

        if (userProfile && userProfile.is_active === false) {
          await supabase.auth.signOut();
          setProfile(null);
          setSession(null);
          setAuthError('Account inactive. Contact Super Admin.');
          return;
        }

        setProfile(userProfile);

        if (event === 'SIGNED_IN' && userProfile) {
          await recordActivityLog({
            userId: userProfile.id,
            userName: userProfile.full_name,
            userRole: userProfile.role,
            actionType: 'LOGIN',
            entityType: 'auth',
            entityId: userProfile.id,
            description: `${userProfile.full_name} (${userProfile.role}) signed in`,
            metadata: { platform: navigator.userAgent.slice(0, 120) },
          });
        }
      } else {
        setProfile(null);
      }
      setLoading(false);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [fetchProfile]);

  const signIn = async (email, password) => {
    setAuthError('');
    setLoading(true);
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      setLoading(false);
      setAuthError(error.message);
      return { error };
    }
    return { data };
  };

  const signOut = async () => {
    if (profile) {
      await recordActivityLog({
        userId: profile.id,
        userName: profile.full_name,
        userRole: profile.role,
        actionType: 'LOGOUT',
        entityType: 'auth',
        entityId: profile.id,
        description: `${profile.full_name} signed out`,
      });
    }
    await supabase.auth.signOut();
    setProfile(null);
    setSession(null);
  };

  const toggleSimpleMode = async () => {
    if (!profile) return;
    const nextValue = !profile.simple_mode;

    // Optimistic UI update
    setProfile((prev) => ({ ...prev, simple_mode: nextValue }));

    const { error } = await supabase
      .from('profiles')
      .update({ simple_mode: nextValue, updated_at: new Date().toISOString() })
      .eq('id', profile.id);

    if (error) {
      console.error('Failed to save simple_mode:', error.message);
      setProfile((prev) => ({ ...prev, simple_mode: !nextValue }));
    }
  };

  const role = profile?.role || 'staff';
  const isSuperAdmin = role === 'super_admin';
  const isOwner = role === 'super_admin' || role === 'owner';
  const simpleMode = Boolean(profile?.simple_mode);

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        role,
        isSuperAdmin,
        isOwner,
        simpleMode,
        loading,
        authError,
        signIn,
        signOut,
        toggleSimpleMode,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
