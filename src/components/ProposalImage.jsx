import React, { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { fetchTaskImage } from '@/lib/aiTaskImage';
import { isPdfMediaUrl } from '@/lib/floorPlanMedia';

export default function ProposalImage({ src, alt, ...props }) {
  const [image, setImage] = useState({ source: null, url: '', error: '' });
  const isPdf = isPdfMediaUrl(src);
  let protectedImage = false;
  try {
    protectedImage = !isPdf && /^\/api\/v1\/ai\/image-tasks\/[^/]+\/image$/.test(new URL(src, window.location.href).pathname);
  } catch { /* Invalid image URLs remain visible as an image load failure. */ }
  useEffect(() => {
    if (!protectedImage) return;
    let active = true;
    let objectUrl;
    fetchTaskImage(src).then(blob => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setImage({ source: src, url: objectUrl, error: '' });
    }).catch(() => {
      if (active) setImage({ source: src, url: '', error: '圖片讀取失敗，請確認服務與存取權限。' });
    });
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [src, protectedImage]);
  if (isPdf) {
    return (
      <div
        className={`${props.className || ''} flex flex-col items-center justify-center gap-2 border border-stone-200 bg-stone-50 p-4 text-center text-stone-700`}
        role="img"
        aria-label={alt || 'PDF 平面配置檔'}
      >
        <FileText className="h-10 w-10 text-rose-600" />
        <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800">PDF 平面圖</span>
        <span className="text-xs text-stone-500">已檢附 PDF 格式平面配置檔（供平面解析用）</span>
      </div>
    );
  }
  if (!protectedImage) return <img {...props} src={src} alt={alt} crossOrigin="anonymous" />;
  if (image.source !== src || !image.url) return <div className={props.className} data-proposal-image-state={image.source === src && image.error ? 'error' : 'pending'} role="status">{image.source === src && image.error ? image.error : '圖片載入中'}</div>;
  return <img {...props} src={image.url} alt={alt} />;
}
