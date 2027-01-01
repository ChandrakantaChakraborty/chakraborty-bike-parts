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

export function normalizeBusinessType(rawType) {
  const val = String(rawType || '').trim().toLowerCase();
  if (val === 'grocery' || val === 'kirana') return 'grocery';
  if (
    val === 'stationery' ||
    val === 'stationery_toys' ||
    val === 'book_shop' ||
    val === 'books'
  ) {
    return 'stationery';
  }
  if (val === 'bike_parts' || val === 'spare_parts') return 'bike_parts';
  return 'bike_parts';
}

export function buildShopFeatures(shop) {
  const businessType = normalizeBusinessType(shop?.business_type);
  const raw =
    shop?.features && typeof shop.features === 'object' ? shop.features : {};
  const isBikeParts = businessType === 'bike_parts';
  const isGrocery = businessType === 'grocery';
  const isStationery = businessType === 'stationery';

  return {
    businessType,
    fastSelection: Boolean(raw.fast_selection ?? (isGrocery || isStationery)),
    enableWeightBilling: Boolean(raw.enable_weight_billing ?? isGrocery),
    enableMechanicRate: Boolean(raw.enable_mechanic_rate ?? isBikeParts),
    enableBikeModel: Boolean(raw.enable_bike_model ?? isBikeParts),
    enableRackLocation: Boolean(
      raw.enable_rack_location ?? (isBikeParts || isStationery)
    ),
  };
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [shop, setShop] = useState(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState('');

  const fetchShop = useCallback(async (shopId) => {
    if (!shopId) return null;

    const { data, error } = await supabase
      .from('shops')
      .select('id, slug, name, phone, address, business_type, features')
      .eq('id', shopId)
      .single();

    if (error) {
      // Fallback if the features column is not migrated yet in an older environment
      const { data: fallbackData, error: fallbackError } = await supabase
        .from('shops')
        .select('id, slug, name, phone, address, business_type')
        .eq('id', shopId)
        .single();

      if (fallbackError) {
        console.error('Shop fetch error:', fallbackError.message);
        return null;
      }
      return { ...fallbackData, features: {} };
    }

    return {
      ...data,
      features:
        data?.features && typeof data.features === 'object'
          ? data.features
          : {},
    };
  }, []);

  const fetchProfile = useCallback(
    async (userId) => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, email, role, simple_mode, is_active, shop_id')
        .eq('id', userId)
        .single();

      if (error) {
        console.error('Profile fetch error:', error.message);
        return { profileData: null, shopData: null };
      }

      const shopData = await fetchShop(data?.shop_id);
      return { profileData: data, shopData };
    },
    [fetchShop]
  );

  const refreshAuth = useCallback(async () => {
    const userId = session?.user?.id || profile?.id;
    if (!userId) return;

    const { profileData, shopData } = await fetchProfile(userId);
    if (profileData && profileData.is_active === false) {
      await supabase.auth.signOut();
      setProfile(null);
      setShop(null);
      setSession(null);
      setAuthError('Your account has been deactivated. Contact Super Admin.');
      return;
    }
    if (profileData) setProfile(profileData);
    if (shopData) setShop(shopData);
  }, [session?.user?.id, profile?.id, fetchProfile]);

  useEffect(() => {
    let mounted = true;

    const initAuth = async () => {
      const {
        data: { session: currentSession },
      } = await supabase.auth.getSession();
      if (!mounted) return;

      setSession(currentSession);
      if (currentSession?.user) {
        const { profileData, shopData } = await fetchProfile(
          currentSession.user.id
        );
        if (mounted) {
          if (profileData && profileData.is_active === false) {
            await supabase.auth.signOut();
            setProfile(null);
            setShop(null);
            setSession(null);
            setAuthError(
              'Your account has been deactivated. Contact Super Admin.'
            );
          } else {
            setProfile(profileData);
            setShop(shopData);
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
        const { profileData, shopData } = await fetchProfile(
          nextSession.user.id
        );
        if (!mounted) return;

        if (profileData && profileData.is_active === false) {
          await supabase.auth.signOut();
          setProfile(null);
          setShop(null);
          setSession(null);
          setAuthError('Account inactive. Contact Super Admin.');
          setLoading(false);
          return;
        }

        setProfile(profileData);
        setShop(shopData);

        if (event === 'SIGNED_IN' && profileData) {
          await recordActivityLog({
            userId: profileData.id,
            userName: profileData.full_name,
            userRole: profileData.role,
            actionType: 'LOGIN',
            entityType: 'auth',
            entityId: profileData.id,
            description: `${profileData.full_name} (${profileData.role}) signed in`,
            metadata: { platform: navigator.userAgent.slice(0, 120) },
          });
        }
      } else {
        setProfile(null);
        setShop(null);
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
    setShop(null);
    setSession(null);
    setAuthError('');
  };

  const toggleSimpleMode = async () => {
    if (!profile) return;
    const nextValue = !profile.simple_mode;

    setProfile((prev) => ({ ...prev, simple_mode: nextValue }));

    const { error } = await supabase
      .from('profiles')
      .update({
        simple_mode: nextValue,
        updated_at: new Date().toISOString(),
      })
      .eq('id', profile.id);

    if (error) {
      console.error('Failed to save simple_mode:', error.message);
      setProfile((prev) => ({ ...prev, simple_mode: !nextValue }));
    }
  };

  const shopId = profile?.shop_id || shop?.id || null;
  const businessType = normalizeBusinessType(shop?.business_type);
  const shopFeatures = buildShopFeatures(shop);
  const role = profile?.role || 'staff';
  const isSuperAdmin = role === 'super_admin';
  const isOwner = role === 'super_admin' || role === 'owner';
  const simpleMode = Boolean(profile?.simple_mode);

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        shop,
        shopId,
        businessType,
        shopFeatures,
        role,
        isSuperAdmin,
        isOwner,
        simpleMode,
        loading,
        authError,
        signIn,
        signOut,
        toggleSimpleMode,
        refreshAuth,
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
