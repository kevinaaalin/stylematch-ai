import React from 'react';
import { floorplanRevisions } from '@/lib/floorplanRevisions';
import { projectFloorPlans } from '@/lib/projectFloorPlans';

export default function FloorplanRevisionPicker({ project, activeSource, onSelect, disabled }) {
  const revisions = floorplanRevisions(project);
  const savedPlans = projectFloorPlans(project);
  const hasSavedSource = savedPlans.includes(activeSource) || revisions.some(item => item.image_role === 'floor_plan' && item.image_url === activeSource);
  const items = [
    ...savedPlans.filter(url => !revisions.some(item => item.image_role === 'floor_plan' && item.image_url === url))
      .map((url, index) => ({ image_url: url, image_role: 'floor_plan', label: `專案已存平面圖 ${index + 1}` })),
    ...revisions.map(item => ({ ...item, label: `${item.image_role === 'floor_plan' ? '平面圖' : '鳥瞰'} · v${item.version || 1}` })),
  ];
  const placeholder = items.length ? '選擇已存平面圖或鳥瞰成果'
    : activeSource ? '目前已載入平面圖，尚無已存成果' : '尚未載入平面圖，也沒有已存成果';
  return <label className="block text-sm font-medium">平面圖／鳥瞰成果
    <select className="mt-2 h-10 w-full rounded border border-stone-300 bg-white px-3" value="" disabled={disabled || !items.length} onChange={event => {
      if (event.target.value !== '') onSelect(items[Number(event.target.value)]);
    }}>
      <option value="">{placeholder}</option>
      {items.map((item, index) => <option key={item.revision_id || `saved-${index}`} value={index}>{item.label}</option>)}
    </select>
    {activeSource && !hasSavedSource && <span className="mt-2 block text-stone-600">目前平面圖已載入，可繼續使用；原圖尚未存入專案。解析版本與鳥瞰成果另行保存。</span>}
  </label>;
}
