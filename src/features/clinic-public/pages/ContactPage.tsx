import React, { useEffect, useState } from 'react';
import { MapPin, Phone, Clock, Send, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useDevStore } from '@/dev/dev-store';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import type { ClinicBranch } from '@/features/clinic/mocks/clinic.data';

const ContactPage: React.FC = () => {
  const { language } = useDevStore();
  const isAr = language === 'ar';
  const [branches, setBranches] = useState<ClinicBranch[]>([]);
  const [sent, setSent] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    clinicApi.getBranches().then(setBranches).catch(() => {});
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !message.trim()) return;
    setSent(true);
    setName('');
    setPhone('');
    setMessage('');
  };

  return (
    <div className="mx-auto max-w-[var(--content-max-width)] px-4 sm:px-6 py-10 space-y-10 text-start">
      <div className="space-y-2 border-b border-[var(--border-default)] pb-6">
        <h1 className="text-3xl font-extrabold text-[var(--text-primary)]">
          {isAr ? 'الفروع والتواصل' : 'Clinic Branches & Contact'}
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          {isAr ? 'يسعدنا تواصلكم لحجز المواعيد أو الاستفسار عن الخدمات الطبية.' : 'Reach out for booking support or general clinic inquiries.'}
        </p>
      </div>

      <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 flex items-center gap-3 text-sm text-red-900 dark:text-red-200">
        <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
        <p>
          {isAr
            ? 'تنبيه هام: هذه المنصة مخصصة للمتابعة والحجز وليس لاستقبال حالات الطوارئ الحرجة. في حالات الطوارئ يرجى الاتصال بالإسعاف 123 فوراً.'
            : 'Important: For medical emergencies please call 123 or go to the nearest emergency room immediately.'}
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-8">
        <div className="lg:col-span-6 space-y-4">
          {branches.map((br) => (
            <div key={br.branch_id} className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-2.5">
              <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                <MapPin className="h-4 w-4 text-teal-600" />
                <span>{isAr ? br.name_ar : br.name_en}</span>
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">{isAr ? br.address_ar : br.address_en}</p>
              <p className="text-xs text-[var(--text-muted)] flex items-center gap-2">
                <Clock className="h-3.5 w-3.5" />
                <span>{isAr ? br.working_hours_ar : br.working_hours_en}</span>
              </p>
              <p className="text-xs font-bold text-teal-600 flex items-center gap-2">
                <Phone className="h-3.5 w-3.5" />
                <bdi dir="ltr" className="font-mono">{br.phone}</bdi>
              </p>
            </div>
          ))}
        </div>

        <div className="lg:col-span-6 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 space-y-5">
          <h2 className="text-lg font-bold text-[var(--text-primary)]">
            {isAr ? 'أرسل استفساراً للعيادة' : 'Send an Inquiry'}
          </h2>
          {sent ? (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-5 text-center space-y-2">
              <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
              <p className="text-sm font-bold text-[var(--text-primary)]">
                {isAr ? 'تم استلام رسالتك بنجاح' : 'Message received successfully'}
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                {isAr ? 'سيتواصل معك فريق خدمة المرضى في أقرب وقت.' : 'Our patient care team will reply shortly.'}
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1.5">{isAr ? 'الاسم الكامل' : 'Full Name'}</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3.5 text-sm focus:border-teal-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">{isAr ? 'رقم الهاتف' : 'Phone Number'}</label>
                <input
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+20 10..."
                  className="h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3.5 text-sm text-start focus:border-teal-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1.5">{isAr ? 'الرسالة' : 'Message'}</label>
                <textarea
                  required
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] p-3.5 text-sm focus:border-teal-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-teal-600 text-sm font-bold text-white hover:bg-teal-500 transition"
              >
                <Send className="h-4 w-4" />
                <span>{isAr ? 'إرسال الاستفسار' : 'Send Message'}</span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default ContactPage;
