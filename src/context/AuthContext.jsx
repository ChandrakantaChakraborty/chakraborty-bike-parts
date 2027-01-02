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
    enablePackBilling: Boolean(
      raw.enable_pack_billing ?? (isGrocery || isStationery)
    ),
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
  const [allShops, setAllShops] = useState([]);
  const [selectedShopId, setSelectedShopId] = useState(() => {
    try {
      return localStorage.getItem('ck_active_shop_id') || null;
    } catch {
      return null;
    }
  });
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
      console.error('Shop fetch error:', error.message);
      return null;
    }

    return {
      ...data,
      features:
        data?.features && typeof data.features === 'object'
          ? data.features
          : {},
    };
  }, []);

  const fetchAllShops = useCallback(async () => {
    const { data, error } = await supabase
      .from('shops')
      .select('id, slug, name, phone, address, business_type, features')
      .order('name', { ascending: true });

    if (!error && Array.isArray(data)) {
      setAllShops(data);
      return data;
    }
    return [];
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

      const roleClean = String(data?.role || '').trim().toLowerCase();
      let targetShopId = data?.shop_id;

      if (roleClean === 'platform_admin') {
        const shopsList = await fetchAllShops();
        let savedChoice = null;
        try {
          savedChoice = localStorage.getItem('ck_active_shop_id');
        } catch {}
        const match = shopsList.find((s) => s.id === savedChoice);
        targetShopId = match ? match.id : shopsList[0]?.id || data?.shop_id;
      }

      const shopData = await fetchShop(targetShopId);
      return { profileData: data, shopData };
    },
    [fetchShop, fetchAllShops]
  );

  const switchShop = useCallback(
    async (targetShopId) => {
      const roleClean = String(profile?.role || '').trim().toLowerCase();
      if (roleClean !== 'platform_admin') return;

      const newShop = await fetchShop(targetShopId);
      if (newShop) {
        setShop(newShop);
        setSelectedShopId(targetShopId);
        try {
          localStorage.setItem('ck_active_shop_id', targetShopId);
        } catch {}
      }
    },
    [profile?.role, fetchShop]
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
      setAuthError('Your account has been deactivated. Contact Admin.');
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
            setAuthError('Your account has been deactivated. Contact Admin.');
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
    } = supabase.auth.onAuthStateChange(async (_event, nextSession) => {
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
          setAuthError('Account inactive. Contact Admin.');
          setLoading(false);
          return;
        }

        setProfile(profileData);
        setShop(shopData);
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

    // আসল লগইন হলেই শুধু একবার LOGIN লগ সেভ হবে (রিফ্রেশ/ট্যাব বদলালে আর হবে না)
    if (data?.user?.id) {
      try {
        const { profileData, shopData } = await fetchProfile(data.user.id);
        if (profileData && profileData.is_active !== false) {
          await recordActivityLog({
            userId: profileData.id,
            userName: profileData.full_name,
            userRole: profileData.role,
            shopId: shopData?.id || profileData.shop_id || null,
            actionType: 'LOGIN',
            entityType: 'auth',
            entityId: profileData.id,
            description: `${profileData.full_name} (${profileData.role}) signed in to ${shopData?.name || 'Shop'}`,
            metadata: {
              platform: navigator.userAgent.slice(0, 140),
              screen: `${window.innerWidth}x${window.innerHeight}`,
            },
          });
        }
      } catch (logErr) {
        console.warn('Login log skipped:', logErr?.message);
      }
    }

    return { data };
  };

  const signOut = async () => {
    if (profile) {
      await recordActivityLog({
        userId: profile.id,
        userName: profile.full_name,
        userRole: profile.role,
        shopId: shop?.id || profile.shop_id || null,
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

  const roleClean = String(profile?.role || '').trim().toLowerCase();
  const isPlatformAdmin = roleClean === 'platform_admin';
  const isOwner = roleClean === 'owner' || isPlatformAdmin;
  const isManager = roleClean === 'super_admin';

  const shopId = isPlatformAdmin
    ? shop?.id || selectedShopId || profile?.shop_id || null
    : profile?.shop_id || shop?.id || null;

  const businessType = normalizeBusinessType(shop?.business_type);
  const shopFeatures = buildShopFeatures(shop);
  const simpleMode = Boolean(profile?.simple_mode);

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        shop,
        shopId,
        allShops,
        switchShop,
        businessType,
        shopFeatures,
        role: roleClean || 'staff',
        isPlatformAdmin,
        isOwner,
        isManager,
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
