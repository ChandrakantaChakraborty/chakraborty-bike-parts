import { supabase } from '../config/supabase';

export function isStrictlyOwner(profile) {
  return (
    String(profile?.role || '')
      .trim()
      .toLowerCase() === 'owner'
  );
}

export async function verifyOwnerPassword(password) {
  if (!password || !String(password).trim()) {
    return { ok: false, error: 'ডিলিট করার জন্য Owner পাসওয়ার্ড লিখতে হবে।' };
  }

  const { data: userData, error: userError } = await supabase.auth.getUser();
  const email = userData?.user?.email;

  if (userError || !email) {
    return { ok: false, error: 'লগইন করা Owner অ্যাকাউন্ট পাওয়া যায়নি।' };
  }

  const { error: authError } = await supabase.auth.signInWithPassword({
    email,
    password: String(password),
  });

  if (authError) {
    return { ok: false, error: 'পাসওয়ার্ড ভুল হয়েছে। ডিলিট বাতিল করা হলো।' };
  }

  return { ok: true };
}
