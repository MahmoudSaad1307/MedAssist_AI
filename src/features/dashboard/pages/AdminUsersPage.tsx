import React, { useEffect, useState } from 'react';
import { UserCheck, Shield } from 'lucide-react';
import { apiClient } from '@/core/api/api-client';
import { DEMO_ACCOUNTS, type AuthUser } from '@/core/auth/auth.store';
import { useDevStore } from '@/dev/dev-store';

const AdminUsersPage: React.FC = () => {
  const { language } = useDevStore();
  const isAr = language === 'ar';
  const [users, setUsers] = useState<AuthUser[]>([]);

  useEffect(() => {
    apiClient
      .get<{ users: AuthUser[] }>('/api/admin/users')
      .then((res) => setUsers(res.users))
      .catch(() => {
        setUsers(Object.values(DEMO_ACCOUNTS).map((d) => d.user));
      });
  }, []);

  return (
    <div className="space-y-6 text-start">
      <div className="border-b border-[var(--border-default)] pb-4">
        <h1 className="text-2xl font-extrabold">{isAr ? 'إدارة المستخدمين والصلاحيات' : 'Users & Access Management'}</h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          {isAr
            ? 'عرض حسابات المرضى والأطباء والمسؤولين (دون عرض أو تعديل البيانات السريرية).'
            : 'Manage clinic user accounts and roles (no clinical record editing).'}
        </p>
      </div>

      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] overflow-hidden">
        <table className="w-full text-xs text-start">
          <thead className="bg-[var(--surface-subtle)] border-b border-[var(--border-default)]">
            <tr>
              <th className="p-3.5 font-bold">{isAr ? 'الاسم' : 'Name'}</th>
              <th className="p-3.5 font-bold">{isAr ? 'البريد الإلكتروني' : 'Email'}</th>
              <th className="p-3.5 font-bold">{isAr ? 'الدور' : 'Role'}</th>
              <th className="p-3.5 font-bold">{isAr ? 'الحالة' : 'Status'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {users.map((u) => (
              <tr key={u.user_id} className="hover:bg-[var(--surface-subtle)]/50">
                <td className="p-3.5 font-semibold flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-teal-600 shrink-0" />
                  <span>{u.full_name}</span>
                </td>
                <td className="p-3.5 font-mono">
                  <bdi dir="ltr">{u.email}</bdi>
                </td>
                <td className="p-3.5">
                  <span className="inline-flex items-center gap-1 rounded-md bg-teal-500/10 px-2 py-0.5 font-bold text-teal-700 dark:text-teal-300">
                    <Shield className="h-3 w-3" />
                    {u.role === 'doctor' ? (isAr ? 'طبيب' : 'Doctor') : u.role === 'admin' ? (isAr ? 'إدارة' : 'Admin') : isAr ? 'مريض' : 'Patient'}
                  </span>
                </td>
                <td className="p-3.5">
                  <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-bold text-emerald-700 dark:text-emerald-300">
                    {isAr ? 'نشط' : 'Active'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default AdminUsersPage;
