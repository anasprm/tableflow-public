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

  const handleUpgrade = async () => {
    setUpgrading(true);
    try {
      const res = await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: { plan: requiredPlan.id },
      });
      updateRestaurant(res.restaurant);
    } finally {
      setUpgrading(false);
    }
  };

  return (
    <div className="flex min-h-[calc(100vh-8rem)] items-center justify-center p-6">
      <div className="tf-card-elevated w-full max-w-md p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#e4e1d9] bg-[#f6f5f1] text-[#122019]">
            <Lock className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-[#141715]">{featureLabel} requires an upgrade</h2>
            <p className="text-xs text-[#6e7671]">
              Active package: <span className="font-medium text-[#141715]">{currentPlan.name}</span>
            </p>
          </div>
        </div>

        <p className="mt-4 text-sm text-[#4a524d]">
          Switch to <span className="font-semibold text-[#141715]">{requiredPlan.name}</span> ({requiredPlan.priceLabel}/month) to unlock {featureLabel.toLowerCase()}.
        </p>

        <ul className="mt-4 space-y-2 rounded-lg border border-[#e4e1d9] bg-[#faf9f6] p-4 text-xs text-[#4a524d]">
          {requiredPlan.highlights.map((item) => (
            <li key={item} className="flex items-start gap-2">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#166534]" />
              <span>{item}</span>
            </li>
          ))}
        </ul>

        <button
          onClick={handleUpgrade}
          disabled={upgrading}
          className="tf-btn-primary mt-5 w-full py-2.5 text-sm disabled:opacity-60"
        >
          {upgrading ? 'Updating package…' : `Switch to ${requiredPlan.name} (${requiredPlan.priceLabel}/mo)`}
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
