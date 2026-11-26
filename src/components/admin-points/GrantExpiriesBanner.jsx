import React from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { GRANT_EXPIRY_STATUS_LABELS, formatGrantExpiryTierRevert } from "./adminPointsFormatters";

/**
 * Read-only banner displaying scheduled/expired/cancelled test-period point grant expiries.
 */
export function GrantExpiriesBanner({ grantExpiries = [], grantExpiriesError = "" }) {
  if (grantExpiries.length === 0 && !grantExpiriesError) {
    return null;
  }

  return (
    <Card className="border-amber-200">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">測試期贈點到期設定</CardTitle>
      </CardHeader>
      <CardContent className="overflow-x-auto p-0">
        {grantExpiriesError ? (
          <p className="px-4 py-3 text-sm text-red-600">{grantExpiriesError}</p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="bg-stone-50 text-stone-500">
              <tr>
                <th className="px-4 py-2">會員</th>
                <th className="px-4 py-2">贈點</th>
                <th className="px-4 py-2">到期</th>
                <th className="px-4 py-2">狀態</th>
                <th className="px-4 py-2">預計／實際收回</th>
                <th className="px-4 py-2">等級回復</th>
              </tr>
            </thead>
            <tbody>
              {grantExpiries.map((item) => (
                <tr key={item.id} className="border-t border-stone-100">
                  <td className="px-4 py-2">{item.email || item.user_id}</td>
                  <td className="px-4 py-2">{item.granted_points}</td>
                  <td className="px-4 py-2">{item.expires_at}</td>
                  <td className="px-4 py-2">{GRANT_EXPIRY_STATUS_LABELS[item.status] || item.status}</td>
                  <td className="px-4 py-2">
                    {item.status === "scheduled" ? (item.preview?.clawback_points ?? 0) : item.clawback_points}
                  </td>
                  <td className="px-4 py-2">{formatGrantExpiryTierRevert(item)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </CardContent>
    </Card>
  );
}
