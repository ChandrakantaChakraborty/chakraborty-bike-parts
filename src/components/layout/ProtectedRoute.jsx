import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

export function ProtectedRoute({ children, requireOwner = false }) {
  const { session, profile, isOwner, isManager, isPlatformAdmin, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-6">
        <div className="h-10 w-10 rounded-full border-4 border-blue-600 border-t-transparent animate-spin mb-3" />
        <p className="text-sm font-medium text-slate-600">
          সেশন ও রোল যাচাই হচ্ছে...
        </p>
      </div>
    );
  }

  if (!session || !profile) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // ম্যানেজার (super_admin)-ও ইনভেন্টরি পেজ দেখতে পারে, তবে কিছু এডিট লক থাকবে Parts.jsx-এ
  const hasElevatedAccess = isOwner || isManager || isPlatformAdmin;

  if (requireOwner && !hasElevatedAccess) {
    return <Navigate to="/pos" replace />;
  }

  return children;
}
