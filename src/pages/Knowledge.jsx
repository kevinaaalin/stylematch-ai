import React from "react";
import { Link } from "react-router-dom";

export default function Knowledge() {
  return (
    <section className="mx-auto max-w-3xl px-6 py-16">
      <h1 className="text-2xl font-semibold">TIGI 知識查詢</h1>
      <p className="mt-3 text-stone-600">公開版不提供此查詢。</p>
      <Link to="/" className="mt-6 inline-block underline">返回首頁</Link>
    </section>
  );
}
