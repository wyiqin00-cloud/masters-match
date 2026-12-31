"use client";

import Link from "next/link";
import { useState } from "react";
import { useApp } from "@/components/AppContext";
import { accountEnabled, requestCode } from "@/lib/account-client";
import { snapshotSchema, type Account } from "@/lib/account-snapshot";

const button = "rounded-full bg-oxford text-paper-light px-5 py-2 disabled:opacity-50";
const input = "mt-2 block w-full rounded border border-rule-strong bg-paper-card p-3";

export default function AccountPage() {
  const { account, enterAccount, leaveAccount, hasSavedProfile, profile, compareIds, profileReady } = useApp();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [verify, setVerify] = useState<Awaited<ReturnType<typeof requestCode>> | null>(null);
  const [pending, setPending] = useState<Account | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState(account?.saved);
  const current = { profile: hasSavedProfile ? profile : null, compareIds };
  const canonical = snapshotSchema.safeParse(current);
  const synced = last && canonical.success && JSON.stringify(last) === JSON.stringify(canonical.data);
  const perform = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error && e.name === "Error" ? e.message : "操作失败，请检查网络和档案字段后重试。");
    } finally {
      setBusy(false);
    }
  };

  if (!profileReady) return <p role="status">正在读取档案…</p>;
  return (
    <main className="mx-auto max-w-xl px-5 py-12 text-ink">
      <h1 className="mb-5 font-serif text-3xl">{account ? "我的账号" : "登录找回档案"}</h1>
      <section className="vellum-card space-y-5 rounded p-6 text-sm leading-relaxed">
        {account ? (
          <>
            <p role="status">{synced ? "已同步到账号" : "尚未同步本次资料"} · 已选 {compareIds.length} 个对比项目</p>
            <p>同步会把已保存的学业、经历、偏好和对比清单发送到账号服务，替换账号中的上一版。昵称、简历原文和聊天记录不参与同步。</p>
            <p>刷新或退出后将回到本机游客档案。尚未同步的账号资料会丢失。</p>
            <div className="flex flex-wrap items-center gap-4">
              <button className={button} disabled={busy || Boolean(synced)} onClick={() => perform(async () => {
                await account.sync(current);
                setLast(snapshotSchema.parse(current));
              })}>同步到账号</button>
              <Link href="/profile" className="underline">查看档案</Link>
              <button disabled={busy} onClick={() => {
                if (synced || window.confirm("尚未同步的修改会丢失，确认退出？")) leaveAccount();
              }}>退出账号</button>
            </div>
          </>
        ) : pending ? (
          <>
            <p>这个账号还没有档案。本机有游客资料，是否导入本次会话？你可以核对后再决定是否同步。原游客资料会保留在浏览器。</p>
            <button className={button} onClick={() => enterAccount(pending, true)}>导入本机资料</button>
            <button className="ml-3 underline" onClick={() => enterAccount(pending, false)}>从空白开始</button>
          </>
        ) : accountEnabled ? (
          <form className="space-y-4" onSubmit={e => {
            e.preventDefault();
            void perform(async () => {
              if (!verify) {
                const check = await requestCode(email.trim());
                setVerify(() => check);
                return;
              }
              const next = await verify(code.trim());
              if (!next.saved && (hasSavedProfile || compareIds.length)) setPending(next);
              else enterAccount(next, false);
            });
          }}>
            <p>通过邮箱验证码登录或注册，找回上次同步的档案和对比项目。邮箱将发送到本部署的 Supabase 账号服务。登录不会覆盖本机游客资料。</p>
            <label className="block">邮箱
              <input className={input} type="email" autoComplete="email" required disabled={busy || !!verify}
                value={email} onChange={e => setEmail(e.target.value)} />
            </label>
            {verify && <label className="block">邮箱验证码
              <input className={input} required inputMode="numeric" autoComplete="one-time-code"
                value={code} onChange={e => setCode(e.target.value)} />
            </label>}
            <button disabled={busy} className={button}>{busy ? "请稍候…" : verify ? "验证并登录" : "发送验证码"}</button>
            {verify && <button type="button" disabled={busy} className="ml-3 underline" onClick={() => {
              setVerify(null); setCode(""); setError("");
            }}>更换邮箱或重新发送</button>}
          </form>
        ) : <p>本站暂未启用账号同步。你仍可在本浏览器保存档案和对比清单。</p>}
        {error && <p role="alert" className="text-status-fail">{error}</p>}
        {!account && <Link className="block underline" href="/profile">先以游客身份使用</Link>}
      </section>
    </main>
  );
}
