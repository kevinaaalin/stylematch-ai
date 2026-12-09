import React, { useState } from "react";
import { Download, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { buildFloorplanDesignReport, floorplanReportHtml } from "@/lib/floorplanDesignReport";

export default function FloorplanDesignReport({ model, snapshot, filename, birdseye, views, finish, defaultTheme, disabled }) {
  const [title, setTitle] = useState("");
  const [theme, setTheme] = useState("");
  const [notes, setNotes] = useState("");
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const ready = Boolean(birdseye && views.length && views.every(view => view.image));
  const current = ready && report?.images.length === views.length + 1
    && report.images[0].image === birdseye && views.every((view, i) => report.images[i + 1].image === view.image);

  function generate(event) {
    event.preventDefault();
    if (!ready || disabled) return;
    setError("");
    try { setReport(buildFloorplanDesignReport({ title, theme: theme || defaultTheme, notes, filename, finish, model, snapshot, birdseye, views })); }
    catch (err) { setError(err.message); }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([floorplanReportHtml(report)], { type: "text/html;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "StyleMatch-floorplan-design-report.html";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="space-y-4 border-t border-stone-200 pt-5" aria-labelledby="floorplan-design-report-heading">
    <h2 id="floorplan-design-report-heading" className="text-xl font-semibold">設計報告</h2>
    <form className="max-w-3xl space-y-3" onSubmit={generate}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">報告案名<Input className="mt-1" maxLength={120} value={title}
          onChange={event => { setTitle(event.target.value); setReport(null); }} /></label>
        <label className="block text-sm">設計風格<Input className="mt-1" maxLength={80} value={theme} placeholder={defaultTheme}
          onChange={event => { setTheme(event.target.value); setReport(null); }} /></label>
      </div>
      <label className="block text-sm">空間需求與已確認條件<Textarea className="mt-1" value={notes} maxLength={600}
        onChange={event => { setNotes(event.target.value); setReport(null); }} /></label>
      <Button type="submit" disabled={!ready || disabled}><FileText className="mr-2 h-4 w-4" />生成完整設計報告</Button>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </form>
    {current && <article className="max-w-3xl space-y-4 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 break-words text-lg font-semibold">{report.name}</h3>
        <Button type="button" size="sm" variant="outline" onClick={download}><Download className="mr-2 h-4 w-4" />下載報告</Button>
      </div>
      {report.sections.map(section => <section key={section.title}>
        <h4 className="font-semibold">{section.title}</h4>
        <dl className="mt-2 space-y-2 text-sm">
          {section.entries.map(([label, text]) => <div key={label} className="break-words">
            <dt className="font-medium">{label}</dt><dd className="whitespace-pre-wrap text-stone-700">{text}</dd>
          </div>)}
        </dl>
      </section>)}
    </article>}
  </section>;
}
