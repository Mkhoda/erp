"use client";
import React from "react";
import SessionSettings from "../../../components/settings/SessionSettings";

export default function SecuritySettingsPage() {
  return (
    <div className="card-theme" dir="rtl">
      <div className="card-theme-body">
        <h1 className="mb-6 font-bold text-theme-primary text-xl max-md:hidden">تنظیمات نشست‌ها</h1>
        <SessionSettings />
      </div>
    </div>
  );
}
