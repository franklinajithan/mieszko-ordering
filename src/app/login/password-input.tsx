"use client";

import { useState } from "react";

export function PasswordInput() {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor="password" className="block text-sm font-medium text-slate-800">Password</label>
      <div className="mt-2 flex rounded-lg border border-slate-300 focus-within:border-blue-700 focus-within:ring-2 focus-within:ring-blue-700/25">
        <input id="password" name="password" type={visible ? "text" : "password"} autoComplete="current-password"
          required maxLength={256} className="min-w-0 flex-1 rounded-l-lg px-3 py-2.5 outline-none" />
        <button type="button" onClick={() => setVisible(!visible)} aria-controls="password"
          className="border-l border-slate-200 px-3 text-sm font-medium text-blue-800 focus-visible:outline-2 focus-visible:outline-blue-700">
          {visible ? "Hide password" : "Show password"}
        </button>
      </div>
    </div>
  );
}
