"use client";

import { useState } from "react";

export function PasswordInput() {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor="password" className="block text-sm font-medium text-slate-800">Password</label>
      <div className="mt-1 flex rounded-md border border-slate-300 focus-within:ring-2 focus-within:ring-emerald-700">
        <input id="password" name="password" type={visible ? "text" : "password"} autoComplete="current-password"
          required maxLength={256} className="min-w-0 flex-1 rounded-l-md p-2.5 outline-none" />
        <button type="button" onClick={() => setVisible(!visible)}
          className="border-l border-slate-200 px-3 text-sm font-medium text-emerald-800">
          {visible ? "Hide password" : "Show password"}
        </button>
      </div>
    </div>
  );
}
