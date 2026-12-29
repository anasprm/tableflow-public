import React, { useState } from 'react';
import { Lock, Check, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { apiFetch } from '../lib/api.js';
import { getPlan, getRequiredPlan, planHasFeature } from '../lib/plans.js';

export default function PlanGate({ feature, featureLabel, children }) {
  const { restaurant, updateRestaurant } = useAuth();
  const [upgrading, setUpgrading] = useState(false);

  const currentPlanId = restaurant?.plan || 'starter';
  if (planHasFeature(currentPlanId, feature)) {
    return children;
  }

  const currentPlan = getPlan(currentPlanId);
  const requiredPlan = getRequiredPlan(feature);

  const [licenceKey, setLicenceKey] = useState('');
  const [error, setError] = useState('');

  const handleUpgrade = async (e) => {
    e?.preventDefault?.();
    setError('');
    setUpgrading(true);
    try {
      const res = await apiFetch('/api/admin/plan/activate', {
        method: 'POST',
        body: { plan: requiredPlan.id, licenceKey: licenceKey.trim() },
      });
      updateRestaurant(res.restaurant);
    } catch (err) {
      setError(err.message);
    } finally {
      setUpgrading(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-8rem)] items-center justify-center p-6">
      <div className="tf-card-elevated w-full max-w-md p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#e5e3dc] bg-[#faf9f7] text-[#171a1c]">
            <Lock className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[#141618]">{featureLabel} requires an upgrade</h2>
            <p className="text-xs text-[#636b73]">
              Active package: <span className="font-medium text-[#141618]">{currentPlan.name}</span>
            </p>
          </div>
        </div>

        <p className="mt-4 text-sm text-[#495057]">
          Switch to <span className="font-semibold text-[#141618]">{requiredPlan.name}</span> ({requiredPlan.priceLabel}/month) to enable {featureLabel.toLowerCase()}.
        </p>

        <ul className="mt-4 space-y-2 rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] p-4 text-xs text-[#495057]">
          {requiredPlan.highlights.map((item) => (
            <li key={item} className="flex items-start gap-2">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#166534]" />
              <span>{item}</span>
            </li>
          ))}
        </ul>

        <form onSubmit={handleUpgrade} className="mt-5 space-y-2.5">
          <label className="tf-label">Package licence key</label>
          <input
            required
            value={licenceKey}
            onChange={(e) => setLicenceKey(e.target.value)}
            placeholder="TF-GRO-XXXX-XXXX-XXXX"
            className="tf-input font-mono-num px-3 py-2 text-xs uppercase"
          />
          {error && <p className="text-xs font-medium text-red-700">{error}</p>}
          <button
            type="submit"
            disabled={upgrading || !licenceKey.trim()}
            className="tf-btn-primary w-full py-2.5 text-sm disabled:opacity-60"
          >
            {upgrading ? 'Verifying licence…' : `Activate ${requiredPlan.name} (${requiredPlan.priceLabel}/mo)`}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
