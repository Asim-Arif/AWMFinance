import { signIn } from "@/auth";
import { ShieldCheck } from "lucide-react";

export default function LoginPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-50 via-indigo-50/40 to-slate-100 p-6">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-xl shadow-slate-200/60 ring-1 ring-slate-200/80 p-8 text-center">
        <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center text-white font-bold text-xl shadow-md">
          AW
        </div>
        <h1 className="mt-5 text-2xl font-bold tracking-tight text-slate-900">
          AWM Finance
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          Private Financial Reconciliation & Audit Ledger
        </p>

        <div className="mt-6 flex items-center justify-center gap-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-xl py-2.5 px-4">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          Restricted to authorized owner email only
        </div>

        <form
          action={async () => {
            "use server";
            await signIn("google", { redirectTo: "/" });
          }}
          className="mt-6"
        >
          <button
            type="submit"
            className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-all shadow-sm cursor-pointer"
          >
            Sign in with Google
          </button>
        </form>
      </div>
    </div>
  );
}
