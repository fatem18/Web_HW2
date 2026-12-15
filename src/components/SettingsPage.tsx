import { useState } from 'react';
import type { ReviewSettings } from '../domain/types';

interface SettingsPageProps {
  intervalUnit: ReviewSettings['intervalUnit'];
  storageIssue: 'invalid' | 'unavailable' | null;
  onIntervalChange: (unit: ReviewSettings['intervalUnit']) => string | null;
}

export function SettingsPage({ intervalUnit, storageIssue, onIntervalChange }: SettingsPageProps) {
  const [error, setError] = useState<string | null>(null);

  return (
    <main>
      <h1>تنظیمات</h1>
      {storageIssue === 'invalid' && <p className="notice" role="status">برخی داده‌های ذخیره‌شده خوانده نشدند. داده‌های معتبر نمایش داده می‌شوند.</p>}
      {storageIssue === 'unavailable' && <p className="notice" role="status">ذخیره‌سازی محلی در دسترس نیست.</p>}

      <section className="panel settings-panel" aria-label="تنظیمات مرور">
        <fieldset className="settings-options" aria-describedby="interval-help">
          <legend>واحد فاصلهٔ مرور</legend>
          <label className="study-mode">
            <input type="radio" name="review-interval" checked={intervalUnit === 'day'}
              onChange={() => setError(onIntervalChange('day'))} />
            عادی (روز)
          </label>
          <label className="study-mode">
            <input type="radio" name="review-interval" checked={intervalUnit === 'minute'}
              onChange={() => setError(onIntervalChange('minute'))} />
            آزمایشی (دقیقه)
          </label>
          <p id="interval-help">فاصله‌های ۱، ۲، ۴، ۸ و ۱۶ با این واحد در جلسه‌های بعدی محاسبه می‌شوند.</p>
        </fieldset>
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
    </main>
  );
}
